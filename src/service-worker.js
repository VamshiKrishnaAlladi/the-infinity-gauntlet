const STORAGE_KEY = 'blockedUrls';
const INTERNAL_URL_PREFIXES = [ 'chrome://', 'chrome-extension://', 'about:' ];
const SCREENSHOT_OFFSCREEN_URL = 'src/screenshot-stitcher.html';
const SCREENSHOT_CAPTURE_DELAY_MS = 700;
const SCREENSHOT_TILE_OVERLAP_PX = 600;
const MAX_SCREENSHOT_DIMENSION = 32767;
const MAX_SCREENSHOT_AREA = 120000000;
const SCREENSHOT_REVIEW_PAGE = 'src/screenshot-review.html';
const CAPTURE_NOTICE_ID = 'infinity-gauntlet-capture-notice';
const TAB_SWITCHED_MESSAGE = 'Capture stopped because you switched tabs. Nothing was saved. To try again, stay on this tab until the screenshot opens.';
const CAPTURE_LOST_MESSAGE = 'Capture stopped because the browser closed the extension in the background. Try again.';
const CAPTURE_CANCELLED_MESSAGE = 'Capture cancelled. Nothing was saved.';
const CAPTURE_STATUS_KEY = 'captureStatus';
const BLOCKED_PAGE = 'src/blocked.html';
const NEW_TAB_PAGE = 'chrome://newtab/';
const MINUTE_MS = 60 * 1000;
const UNDO_BLOCK_WINDOW_MS = 10000;
const CLOCK_TOLERANCE_MS = 2000;
const PAGE_ANSWER_LIMIT_MS = 1000;
const GOING_BACK_LIMIT_MS = 5000;
const BYPASSES_KEY = 'allowedUntil';
const BYPASS_ALARM = 'end-allowed-time';
const BLOCKING_TOOL = 'blocking';
const SCREENSHOTS_TOOL = 'screenshots';
const CAPTURE_COMMAND = 'capture-page';
const TAB_CLOSED_MESSAGE = 'Capture stopped because the tab was closed. Nothing was saved.';
let blockedUrlsCache = [];
let bypassCache = {};
let bypassCheckInterval = null;
let badgeUpdateInterval = null;
let recentBlock = null;
let lastClockCheck = null;
let activeCapture = null;
const reviewTabScreenshotIds = {};
const tabsGoingBack = new Map();
const fallbackCapturedScreenshots = {};
let screenshotStore = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletScreenshotStore : undefined;

if ( !screenshotStore && typeof importScripts === 'function' ) {
    importScripts( 'screenshot-store.js' );
    screenshotStore = globalThis.InfinityGauntletScreenshotStore;
}

if ( !screenshotStore && typeof require !== 'undefined' ) {
    screenshotStore = require( './screenshot-store' );
}

let timeFormat = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletTimeFormat : undefined;

if ( !timeFormat && typeof importScripts === 'function' ) {
    importScripts( 'utils/time-format.js' );
    timeFormat = globalThis.InfinityGauntletTimeFormat;
}

if ( !timeFormat && typeof require !== 'undefined' ) {
    timeFormat = require( './utils/time-format' );
}

let siteRules = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletSiteRules : undefined;

if ( !siteRules && typeof importScripts === 'function' ) {
    importScripts( 'utils/site-rules.js' );
    siteRules = globalThis.InfinityGauntletSiteRules;
}

if ( !siteRules && typeof require !== 'undefined' ) {
    siteRules = require( './utils/site-rules' );
}

let toolState = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletToolState : undefined;

if ( !toolState && typeof importScripts === 'function' ) {
    importScripts( 'utils/tool-state.js' );
    toolState = globalThis.InfinityGauntletToolState;
}

if ( !toolState && typeof require !== 'undefined' ) {
    toolState = require( './utils/tool-state' );
}

let blockWaits = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletBlockWaits : undefined;

if ( !blockWaits && typeof importScripts === 'function' ) {
    importScripts( 'utils/block-waits.js' );
    blockWaits = globalThis.InfinityGauntletBlockWaits;
}

if ( !blockWaits && typeof require !== 'undefined' ) {
    blockWaits = require( './utils/block-waits' );
}

function isInternalUrl( url ) {
    return typeof url === 'string' && INTERNAL_URL_PREFIXES.some( prefix => url.startsWith( prefix ) );
}

function isExpectedPermissionError( error ) {
    const message = error?.message || '';
    return message.includes( 'activeTab permission is not in effect' ) ||
        message.includes( 'Cannot access contents of url' ) ||
        message.includes( 'The extensions gallery cannot be scripted' );
}

async function isToolOn( toolId ) {
    try {
        return toolState.isToolEnabled( await chrome.storage.sync.get( [ toolState.getToolKey( toolId ) ] ), toolId );
    } catch ( error ) {
        console.error( 'Service Worker: Error reading whether a tool is on:', error );
        return true;
    }
}

async function getBlockedUrls() {
    try {
        const result = await chrome.storage.sync.get( [ STORAGE_KEY ] );
        const urls = result[ STORAGE_KEY ] || [];
        blockedUrlsCache = [ ...urls ];
        return urls;
    } catch ( error ) {
        console.error( 'Service Worker: Error retrieving blocked URLs:', error );
        return [ ...blockedUrlsCache ];
    }
}

async function saveBlockedUrls( urls ) {
    blockedUrlsCache = [ ...urls ];

    try {
        await chrome.storage.sync.set( { [ STORAGE_KEY ]: urls } );
    } catch ( error ) {
        console.error( 'Service Worker: Error saving blocked URLs:', error );
        throw error;
    }
}

function validateUrl( url ) {
    return typeof url === 'string' && url.trim().length > 0;
}

function isDuplicate( url, list ) {
    if ( !Array.isArray( list ) ) return false;
    const normalizedUrl = url.toLowerCase().trim();
    return list.some( existingUrl => typeof existingUrl === 'string' && existingUrl.toLowerCase().trim() === normalizedUrl );
}

function findMatchingEntries( targetUrl, blockedList ) {
    if ( typeof targetUrl !== 'string' || !Array.isArray( blockedList ) ) return [];
    const trimmedTarget = targetUrl.trim();
    if ( trimmedTarget.length === 0 ) return [];

    return blockedList.filter(
        entry => validateUrl( entry ) && siteRules.matchesEntry( trimmedTarget, entry.trim() )
    );
}

function isUrlBlocked( targetUrl, blockedList ) {
    return findMatchingEntries( targetUrl, blockedList ).length > 0;
}

// The prefix keeps these apart from allowances saved for a hostname by earlier versions.
function getBypassKey( entry ) {
    return `entry:${entry.trim().toLowerCase()}`;
}

function getEntryBypass( entry ) {
    const bypass = bypassCache[ getBypassKey( entry ) ];
    return bypass?.expiresAt > Date.now() ? bypass : null;
}

function findEntriesInForce( url, blockedUrls ) {
    return findMatchingEntries( url, blockedUrls ).filter( entry => !getEntryBypass( entry ) );
}

// The page is open only while every entry that covers it is allowed, so the first one to end decides.
function getActiveBypass( matchingEntries ) {
    const bypasses = matchingEntries.map( getEntryBypass );
    if ( bypasses.length === 0 || bypasses.includes( null ) ) return null;
    return bypasses.reduce( ( first, bypass ) => ( bypass.expiresAt < first.expiresAt ? bypass : first ) );
}

function allowEntry( entry, { expiresAt, durationMs } ) {
    const key = getBypassKey( entry );
    if ( bypassCache[ key ]?.expiresAt >= expiresAt ) return;
    bypassCache[ key ] = { entry, expiresAt, durationMs };
}

function isValidBypass( bypass ) {
    return Number.isFinite( bypass?.expiresAt ) && Number.isFinite( bypass?.durationMs );
}

// Kept on this device only, so allowing a site here never opens it on another computer.
async function loadBypasses() {
    try {
        const stored = await chrome.storage.local.get( [ BYPASSES_KEY ] );
        const saved = Object.entries( stored?.[ BYPASSES_KEY ] || {} ).filter( ( [ , bypass ] ) => isValidBypass( bypass ) );
        // Earlier versions saved allowances for a hostname, so those need the entries they opened.
        const blockedUrls = saved.some( ( [ , { entry } ] ) => !entry ) ? await getBlockedUrls() : [];

        for ( const [ key, { entry, expiresAt, durationMs } ] of saved ) {
            const entries = entry
                ? [ entry ]
                : blockedUrls.filter( blocked => validateUrl( blocked ) && siteRules.overlapsHostname( blocked.trim(), key ) );
            // More time left than was ever given means the computer's clock was set back.
            const latestEnd = Date.now() + durationMs;
            for ( const allowed of entries ) {
                allowEntry( allowed, { expiresAt: Math.min( expiresAt, latestEnd ), durationMs } );
            }
        }
    } catch ( error ) {
        console.error( 'Service Worker: Error loading allowed sites:', error );
    }
}

async function saveBypasses() {
    try {
        await chrome.storage.local.set( { [ BYPASSES_KEY ]: bypassCache } );
        await scheduleBypassAlarm();
    } catch ( error ) {
        console.error( 'Service Worker: Error saving allowed sites:', error );
    }
}

// Timers stop with the worker. The alarm wakes it when the next allowance ends.
async function scheduleBypassAlarm() {
    const endTimes = Object.values( bypassCache ).map( bypass => bypass.expiresAt );
    if ( endTimes.length === 0 ) {
        await chrome.alarms.clear( BYPASS_ALARM );
    } else {
        await chrome.alarms.create( BYPASS_ALARM, { when: Math.min( ...endTimes ) } );
    }
}

async function addBypass( url, minutes ) {
    if ( !blockWaits.ACCESS_MINUTES.includes( minutes ) ) return false;

    const durationMs = minutes * MINUTE_MS;
    const expiresAt = Date.now() + durationMs;
    for ( const entry of findMatchingEntries( url, await getBlockedUrls() ) ) allowEntry( entry, { expiresAt, durationMs } );
    startBypassExpirationChecker();
    startBadgeUpdate();
    await saveBypasses();
    return true;
}

async function removeBypasses( keys ) {
    const active = keys.filter( key => key in bypassCache );
    if ( active.length === 0 ) return false;

    for ( const key of active ) delete bypassCache[ key ];
    await saveBypasses();
    await updateBadge();
    return true;
}

function getAllowances() {
    const now = Date.now();
    return Object.entries( bypassCache )
        .filter( ( [ , { expiresAt } ] ) => expiresAt > now )
        .map( ( [ key, bypass ] ) => ( { key, ...bypass } ) )
        .sort( ( a, b ) => a.expiresAt - b.expiresAt );
}

// An allowance whose entry is gone would keep counting down on the toolbar icon.
async function removeUnneededBypasses( blockedUrls ) {
    const needed = blockedUrls.filter( validateUrl ).map( getBypassKey );
    await removeBypasses( Object.keys( bypassCache ).filter( key => !needed.includes( key ) ) );
}

async function endBypass( { url, key } ) {
    await cleanupExpiredBypassesAndBlockTabs();
    const blockedUrls = await getBlockedUrls();
    const keys = key ? [ key ] : findMatchingEntries( url, blockedUrls ).map( getBypassKey );
    if ( await removeBypasses( keys ) ) await blockMatchingTabs( blockedUrls );
}

function removeExpiredBypasses() {
    const now = Date.now();
    const expired = {};

    for ( const [ key, bypass ] of Object.entries( bypassCache ) ) {
        if ( bypass.expiresAt > now ) continue;
        expired[ key ] = bypass;
        delete bypassCache[ key ];
    }
    return expired;
}

async function cleanupExpiredBypassesAndBlockTabs() {
    const expired = removeExpiredBypasses();
    if ( Object.keys( expired ).length > 0 ) {
        await saveBypasses();
        await blockMatchingTabs( await getBlockedUrls(), expired );
    }
    if ( Object.keys( bypassCache ).length === 0 ) stopBypassExpirationChecker();
}

// Setting the computer's clock back must not add time, so the end moves back with it.
async function followClockChange() {
    const check = { clock: Date.now(), steady: performance.now() };
    const previous = lastClockCheck || check;
    lastClockCheck = check;

    const setBackMs = ( check.steady - previous.steady ) - ( check.clock - previous.clock );
    if ( setBackMs < CLOCK_TOLERANCE_MS ) return;
    for ( const bypass of Object.values( bypassCache ) ) bypass.expiresAt -= setBackMs;
    await saveBypasses();
}

async function resumeBypasses() {
    await cleanupExpiredBypassesAndBlockTabs();
    if ( Object.keys( bypassCache ).length === 0 ) return;

    startBypassExpirationChecker();
    startBadgeUpdate();
    await saveBypasses();
}

function startBypassExpirationChecker() {
    if ( bypassCheckInterval ) return;
    bypassCheckInterval = setInterval( cleanupExpiredBypassesAndBlockTabs, 5000 );
}

function stopBypassExpirationChecker() {
    if ( bypassCheckInterval ) {
        clearInterval( bypassCheckInterval );
        bypassCheckInterval = null;
    }
}

function formatBadgeTime( remainingMs ) {
    if ( remainingMs <= 0 ) {
        return '';
    }

    const totalSeconds = Math.ceil( remainingMs / 1000 );
    const minutes = Math.floor( totalSeconds / 60 );
    const seconds = totalSeconds % 60;

    return minutes > 0 ? `${minutes}:${seconds.toString().padStart( 2, '0' )}` : `${seconds}s`;
}

function getShortestBypassRemaining() {
    const now = Date.now();
    let shortest = Infinity;

    for ( const { expiresAt } of Object.values( bypassCache ) ) {
        const remaining = expiresAt - now;
        if ( remaining > 0 && remaining < shortest ) {
            shortest = remaining;
        }
    }

    return shortest === Infinity ? 0 : shortest;
}

async function updateBadge() {
    try {
        await followClockChange();
        const remaining = getShortestBypassRemaining();
        if ( remaining > 0 ) {
            await chrome.action.setBadgeText( { text: formatBadgeTime( remaining ) } );
            await chrome.action.setBadgeBackgroundColor( { color: '#6366f1' } );
        } else {
            await chrome.action.setBadgeText( { text: '' } );
            stopBadgeUpdate();
        }
    } catch ( error ) {
        console.error( 'Service Worker: Error updating badge:', error );
    }
}

function startBadgeUpdate() {
    if ( badgeUpdateInterval ) return;
    updateBadge();
    badgeUpdateInterval = setInterval( updateBadge, 1000 );
}

function stopBadgeUpdate() {
    if ( badgeUpdateInterval ) {
        clearInterval( badgeUpdateInterval );
        badgeUpdateInterval = null;
        lastClockCheck = null;
    }
}

function isBlockedPage( url ) {
    return typeof url === 'string' && url.startsWith( chrome.runtime.getURL( BLOCKED_PAGE ) );
}

function getBlockedPageUrl( url, endedBypass ) {
    const address = `${chrome.runtime.getURL( BLOCKED_PAGE )}?url=${encodeURIComponent( url )}`;
    return endedBypass ? `${address}&ended=${Math.round( endedBypass.durationMs / 1000 )}` : address;
}

// Runs in the page, which may have moved on since it was found to be blocked.
function replacePage( from, to ) {
    if ( window.location.href !== from ) return false;
    window.location.replace( to );
    return true;
}

async function waitForPage( answer ) {
    let timer;
    const limit = new Promise( ( resolve, reject ) => {
        timer = setTimeout( () => reject( new Error( 'The page did not answer' ) ), PAGE_ANSWER_LIMIT_MS );
    } );
    try {
        return await Promise.race( [ answer, limit ] );
    } finally {
        clearTimeout( timer );
    }
}

async function replaceInTab( tabId, from, to ) {
    const results = await waitForPage( chrome.scripting.executeScript( {
        target: { tabId },
        injectImmediately: true,
        func: replacePage,
        args: [ from, to ]
    } ) );
    if ( results?.[ 0 ]?.result === false ) throw new Error( 'The page has moved on' );
}

// Takes the blocked address's place in the tab's history. Otherwise Back would lead straight into it again.
async function replaceWithBlockedPage( tabId, url, endedBypass ) {
    const blockedPageUrl = getBlockedPageUrl( url, endedBypass );
    try {
        await replaceInTab( tabId, url, blockedPageUrl );
    } catch {
        // A page that is asleep, busy or closed to extensions can still be sent elsewhere.
        const tab = await chrome.tabs.get( tabId );
        if ( tab.url === url ) await chrome.tabs.update( tabId, { url: blockedPageUrl } );
    }
}

async function blockTab( { id, url }, blockedUrls, endedBypasses ) {
    if ( !url || isInternalUrl( url ) ) return;

    const entries = findEntriesInForce( url, blockedUrls );
    if ( entries.length === 0 ) return;
    const endedBypass = entries.map( entry => endedBypasses[ getBypassKey( entry ) ] ).find( Boolean );
    try {
        await replaceWithBlockedPage( id, url, endedBypass );
    } catch ( error ) {
        console.error( 'Service Worker: Error blocking a tab:', error );
    }
}

async function blockMatchingTabs( blockedUrls, endedBypasses = {} ) {
    try {
        if ( !await isToolOn( BLOCKING_TOOL ) ) return;
        const tabs = await chrome.tabs.query( {} );
        await Promise.all( tabs.map( tab => blockTab( tab, blockedUrls, endedBypasses ) ) );
    } catch ( error ) {
        console.error( 'Service Worker: Error blocking matching tabs:', error );
    }
}

// Blocked pages see these changes themselves and open their site when nothing blocks it any more.
async function handleBlockingSwitch( isOn ) {
    if ( isOn ) await blockMatchingTabs( await getBlockedUrls() );
    else await removeUnneededBypasses( [] );
}

async function addBlockedUrl( url, { beforeBlocking = async () => { } } = {} ) {
    if ( !validateUrl( url ) ) return { success: false, error: 'Please enter a valid URL' };

    const trimmedUrl = url.trim();
    const currentUrls = await getBlockedUrls();
    if ( isDuplicate( trimmedUrl, currentUrls ) ) return { success: false, error: 'This URL is already blocked' };

    const updatedUrls = [ ...currentUrls, trimmedUrl ];
    await saveBlockedUrls( updatedUrls );
    await beforeBlocking();
    await blockMatchingTabs( updatedUrls );
    return { success: true, urls: updatedUrls };
}

async function removeBlockedUrl( url ) {
    if ( !validateUrl( url ) ) return { success: false, error: 'Please enter a valid URL' };

    const currentUrls = await getBlockedUrls();
    const normalized = url.toLowerCase().trim();
    const updatedUrls = currentUrls.filter(
        existing => typeof existing === 'string' && existing.toLowerCase().trim() !== normalized
    );
    await saveBlockedUrls( updatedUrls );
    await removeUnneededBypasses( updatedUrls );
    return { success: true, urls: updatedUrls };
}

async function blockFromTab( url ) {
    return addBlockedUrl( url, {
        // The popup re-reads the status as soon as the tab changes, so this has to be ready by then.
        async beforeBlocking() {
            recentBlock = { entry: url.trim(), endsAt: performance.now() + UNDO_BLOCK_WINDOW_MS };
        }
    } );
}

function getUndoableBlock() {
    const remainingMs = recentBlock ? recentBlock.endsAt - performance.now() : 0;
    return remainingMs > 0 ? { entry: recentBlock.entry, expiresAt: Date.now() + remainingMs } : null;
}

async function undoBlock( url ) {
    if ( getUndoableBlock()?.entry !== url ) return { success: false, error: 'It is too late to undo this block.' };

    const response = await removeBlockedUrl( url );
    recentBlock = null;
    return response;
}

async function getBlockingStatus( url ) {
    const blockedUrls = await getBlockedUrls();
    const matches = findMatchingEntries( url, blockedUrls );
    const undo = getUndoableBlock();
    return {
        success: true,
        isOn: await isToolOn( BLOCKING_TOOL ),
        matches,
        inForce: findEntriesInForce( url, blockedUrls ),
        bypass: getActiveBypass( matches ),
        undo: undo && matches.includes( undo.entry ) ? undo : null
    };
}

function wait( ms ) {
    return new Promise( resolve => setTimeout( resolve, ms ) );
}

function buildScrollPositions( scrollHeight, viewportHeight ) {
    if ( scrollHeight <= viewportHeight ) return [ 0 ];

    const maxScrollY = Math.max( 0, scrollHeight - viewportHeight );
    const overlap = Math.min( SCREENSHOT_TILE_OVERLAP_PX, Math.floor( viewportHeight * 0.5 ) );
    const step = Math.max( 1, viewportHeight - overlap );
    const positions = [];

    for ( let y = 0; y < maxScrollY; y += step ) {
        positions.push( y );
    }

    positions.push( maxScrollY );
    return [ ...new Set( positions ) ];
}

async function executeInTab( tabId, func, args = [], frameId = 0 ) {
    const [ result ] = await chrome.scripting.executeScript( {
        target: {
            tabId,
            frameIds: [ frameId ]
        },
        func,
        args
    } );

    return result?.result;
}

async function getScreenshotFrameIds( tabId ) {
    if ( !chrome.webNavigation?.getAllFrames ) return [ 0 ];

    try {
        const frames = await chrome.webNavigation.getAllFrames( { tabId } );
        if ( !Array.isArray( frames ) || frames.length === 0 ) return [ 0 ];

        const frameIds = frames
            .map( frame => frame?.frameId )
            .filter( frameId => typeof frameId === 'number' );
        return [ ...new Set( [ 0, ...frameIds ] ) ];
    } catch ( error ) {
        return [ 0 ];
    }
}

async function executeInScreenshotFrames( tabId, func, args = [] ) {
    const frameIds = await getScreenshotFrameIds( tabId );
    const results = await Promise.allSettled(
        frameIds.map( async frameId => ( {
            frameId,
            result: await executeInTab( tabId, func, args, frameId )
        } ) )
    );

    return results
        .filter( result => result.status === 'fulfilled' && result.value?.result )
        .map( result => result.value );
}

function getScreenshotMetricsScore( metrics ) {
    if ( !metrics ) return 0;

    const scrollableHeight = Math.max(
        0,
        ( metrics.captureScrollHeight || metrics.scrollHeight || 0 ) -
        ( metrics.captureViewportHeight || metrics.viewportHeight || 0 )
    );
    const visibleWidth = Math.max(
        1,
        ( metrics.scrollContainerRight || metrics.viewportWidth || 0 ) -
        ( metrics.scrollContainerLeft || 0 )
    );
    return scrollableHeight * visibleWidth;
}

function selectScreenshotMetricsFrame( frameResults ) {
    if ( !Array.isArray( frameResults ) || frameResults.length === 0 ) return null;

    return frameResults.reduce( ( best, current ) => {
        const bestScore = getScreenshotMetricsScore( best.result );
        const currentScore = getScreenshotMetricsScore( current.result );
        if ( currentScore > bestScore ) return current;
        if ( currentScore === bestScore && best.frameId !== 0 && current.frameId === 0 ) return current;
        return best;
    } );
}

async function getScreenshotFrameMetrics( tabId ) {
    const frameResults = await executeInScreenshotFrames( tabId, getScreenshotPageMetrics );
    const selectedFrame = selectScreenshotMetricsFrame( frameResults );
    if ( !selectedFrame ) {
        return {
            ...( await executeInTab( tabId, getScreenshotPageMetrics ) ),
            captureFrameId: 0
        };
    }

    return {
        ...selectedFrame.result,
        captureFrameId: selectedFrame.frameId
    };
}

function getScreenshotPageMetrics() {
    function isTransparentColor( color ) {
        return !color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)';
    }

    function getFrameViewportRect() {
        try {
            if ( window.top !== window && window.frameElement ) {
                const rect = window.frameElement.getBoundingClientRect();
                return {
                    isEmbeddedFrame: true,
                    top: Math.max( 0, rect.top ),
                    bottom: Math.max( 0, rect.top ) + Math.max( 1, Math.min( rect.height, window.innerHeight ) ),
                    left: Math.max( 0, rect.left ),
                    right: Math.max( 0, rect.left ) + Math.max( 1, Math.min( rect.width, window.innerWidth ) )
                };
            }
        } catch ( error ) {
            // Cross-origin frame metadata is best-effort; fall back to local viewport coordinates.
        }

        return {
            isEmbeddedFrame: false,
            top: 0,
            bottom: window.innerHeight,
            left: 0,
            right: window.innerWidth
        };
    }

    function getScreenshotBackgroundColor( scrollElement ) {
        const candidates = [
            scrollElement,
            document.body,
            document.documentElement
        ].filter( Boolean );

        for ( const element of candidates ) {
            const color = window.getComputedStyle( element ).backgroundColor;
            if ( !isTransparentColor( color ) ) return color;
        }

        return '#ffffff';
    }

    function getScrollElementScore( element ) {
        const scrollHeight = element.scrollHeight || 0;
        const clientHeight = element.clientHeight || 0;
        const scrollableHeight = scrollHeight - clientHeight;
        if ( scrollableHeight < 8 ) return 0;

        if ( element === document.documentElement || element === document.body || element === document.scrollingElement ) {
            return scrollableHeight * window.innerWidth;
        }

        const style = window.getComputedStyle( element );
        const overflowY = style.overflowY;
        const canScroll = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
        if ( !canScroll ) return 0;

        const rect = element.getBoundingClientRect();
        const visibleWidth = Math.max( 0, Math.min( rect.right, window.innerWidth ) - Math.max( rect.left, 0 ) );
        const visibleHeight = Math.max( 0, Math.min( rect.bottom, window.innerHeight ) - Math.max( rect.top, 0 ) );
        const visibleArea = visibleWidth * visibleHeight;
        if ( visibleArea < window.innerWidth * window.innerHeight * 0.2 ) return 0;

        return scrollableHeight * visibleArea;
    }

    function getScrollElement() {
        const scrollingElement = document.scrollingElement || document.documentElement;
        const candidates = [
            scrollingElement,
            document.documentElement,
            document.body,
            ...Array.from( document.body?.querySelectorAll( '*' ) || [] )
        ].filter( Boolean );

        let bestElement = scrollingElement;
        let bestScore = getScrollElementScore( scrollingElement );

        for ( const element of candidates ) {
            const score = getScrollElementScore( element );
            if ( score > bestScore ) {
                bestScore = score;
                bestElement = element;
            }
        }

        return bestElement;
    }

    const scrollElement = getScrollElement();
    const isWindowScroll = scrollElement === document.documentElement || scrollElement === document.body;
    const frameViewportRect = getFrameViewportRect();
    const rect = scrollElement.getBoundingClientRect();
    const scrollContainerTop = isWindowScroll
        ? frameViewportRect.top
        : frameViewportRect.top + Math.max( 0, rect.top );
    const scrollContainerBottom = isWindowScroll
        ? frameViewportRect.bottom
        : frameViewportRect.top + Math.min( window.innerHeight, rect.bottom );
    const scrollContainerLeft = isWindowScroll
        ? frameViewportRect.left
        : frameViewportRect.left + Math.max( 0, rect.left );
    const scrollContainerRight = isWindowScroll
        ? frameViewportRect.right
        : frameViewportRect.left + Math.min( window.innerWidth, rect.right );
    const captureViewportHeight = Math.max( 1, scrollContainerBottom - scrollContainerTop );
    const captureScrollHeight = isWindowScroll
        ? Math.max( document.documentElement.scrollHeight, document.body?.scrollHeight || 0, window.innerHeight )
        : scrollElement.scrollHeight;
    const scrollWidth = Math.max(
        scrollElement.scrollWidth,
        document.documentElement.scrollWidth,
        document.body?.scrollWidth || 0,
        window.innerWidth
    );
    const usesElementScroll = !isWindowScroll || frameViewportRect.isEmbeddedFrame;
    const outputViewportBottom = frameViewportRect.isEmbeddedFrame ? frameViewportRect.bottom : window.innerHeight;
    const outputHeight = usesElementScroll
        ? Math.ceil( scrollContainerTop + captureScrollHeight + Math.max( 0, outputViewportBottom - scrollContainerBottom ) )
        : captureScrollHeight;
    const backgroundColor = getScreenshotBackgroundColor( scrollElement );

    return {
        scrollWidth,
        scrollHeight: outputHeight,
        captureScrollHeight,
        captureViewportHeight,
        scrollContainerTop,
        scrollContainerBottom,
        scrollContainerLeft,
        scrollContainerRight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollX: isWindowScroll ? window.scrollX : scrollElement.scrollLeft,
        scrollY: isWindowScroll ? window.scrollY : scrollElement.scrollTop,
        devicePixelRatio: window.devicePixelRatio || 1,
        backgroundColor,
        usesElementScroll,
        title: document.title || 'page'
    };
}

function scrollPageForScreenshot( x, y ) {
    function getScrollElementScore( element ) {
        const scrollHeight = element.scrollHeight || 0;
        const clientHeight = element.clientHeight || 0;
        const scrollableHeight = scrollHeight - clientHeight;
        if ( scrollableHeight < 8 ) return 0;

        if ( element === document.documentElement || element === document.body || element === document.scrollingElement ) {
            return scrollableHeight * window.innerWidth;
        }

        const style = window.getComputedStyle( element );
        const overflowY = style.overflowY;
        const canScroll = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
        if ( !canScroll ) return 0;

        const rect = element.getBoundingClientRect();
        const visibleWidth = Math.max( 0, Math.min( rect.right, window.innerWidth ) - Math.max( rect.left, 0 ) );
        const visibleHeight = Math.max( 0, Math.min( rect.bottom, window.innerHeight ) - Math.max( rect.top, 0 ) );
        const visibleArea = visibleWidth * visibleHeight;
        if ( visibleArea < window.innerWidth * window.innerHeight * 0.2 ) return 0;

        return scrollableHeight * visibleArea;
    }

    function getScrollElement() {
        const scrollingElement = document.scrollingElement || document.documentElement;
        const candidates = [
            scrollingElement,
            document.documentElement,
            document.body,
            ...Array.from( document.body?.querySelectorAll( '*' ) || [] )
        ].filter( Boolean );

        let bestElement = scrollingElement;
        let bestScore = getScrollElementScore( scrollingElement );

        for ( const element of candidates ) {
            const score = getScrollElementScore( element );
            if ( score > bestScore ) {
                bestScore = score;
                bestElement = element;
            }
        }

        return bestElement;
    }

    const scrollElement = getScrollElement();
    const isWindowScroll = scrollElement === document.documentElement || scrollElement === document.body;

    if ( isWindowScroll ) {
        window.scrollTo( x, y );
    } else {
        scrollElement.scrollLeft = x;
        scrollElement.scrollTop = y;
    }

    return {
        scrollX: isWindowScroll ? window.scrollX : scrollElement.scrollLeft,
        scrollY: isWindowScroll ? window.scrollY : scrollElement.scrollTop
    };
}

function getScreenshotScrollPosition() {
    function getScrollElementScore( element ) {
        const scrollHeight = element.scrollHeight || 0;
        const clientHeight = element.clientHeight || 0;
        const scrollableHeight = scrollHeight - clientHeight;
        if ( scrollableHeight < 8 ) return 0;

        if ( element === document.documentElement || element === document.body || element === document.scrollingElement ) {
            return scrollableHeight * window.innerWidth;
        }

        const style = window.getComputedStyle( element );
        const overflowY = style.overflowY;
        const canScroll = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
        if ( !canScroll ) return 0;

        const rect = element.getBoundingClientRect();
        const visibleWidth = Math.max( 0, Math.min( rect.right, window.innerWidth ) - Math.max( rect.left, 0 ) );
        const visibleHeight = Math.max( 0, Math.min( rect.bottom, window.innerHeight ) - Math.max( rect.top, 0 ) );
        const visibleArea = visibleWidth * visibleHeight;
        if ( visibleArea < window.innerWidth * window.innerHeight * 0.2 ) return 0;

        return scrollableHeight * visibleArea;
    }

    function getScrollElement() {
        const scrollingElement = document.scrollingElement || document.documentElement;
        const candidates = [
            scrollingElement,
            document.documentElement,
            document.body,
            ...Array.from( document.body?.querySelectorAll( '*' ) || [] )
        ].filter( Boolean );

        let bestElement = scrollingElement;
        let bestScore = getScrollElementScore( scrollingElement );

        for ( const element of candidates ) {
            const score = getScrollElementScore( element );
            if ( score > bestScore ) {
                bestScore = score;
                bestElement = element;
            }
        }

        return bestElement;
    }

    const scrollElement = getScrollElement();
    const isWindowScroll = scrollElement === document.documentElement || scrollElement === document.body;

    return {
        scrollX: isWindowScroll ? window.scrollX : scrollElement.scrollLeft,
        scrollY: isWindowScroll ? window.scrollY : scrollElement.scrollTop
    };
}

function prepareStickyElementsForScreenshot( scrollX, scrollY ) {
    const scrollbarStyle = document.createElement( 'style' );
    scrollbarStyle.id = 'infinity-gauntlet-hide-scrollbars';
    scrollbarStyle.textContent = `
        * {
            scrollbar-width: none !important;
            scrollbar-gutter: auto !important;
        }
        *::-webkit-scrollbar {
            width: 0 !important;
            height: 0 !important;
            display: none !important;
        }
    `;
    document.documentElement.appendChild( scrollbarStyle );

    window.__infinityGauntletScreenshot = {
        trackedElements: [],
        trackedElementSet: new Set(),
        scrollbarStyle,
        scrollX,
        scrollY
    };

    return { prepared: true };
}

function setStickyElementsForScreenshot( mode ) {
    const state = window.__infinityGauntletScreenshot;
    if ( !state ) return { normalizedCount: 0 };

    const edgeThreshold = 16;
    const allElements = [
        document.documentElement,
        document.body,
        ...Array.from( document.body?.querySelectorAll( '*' ) || [] )
    ].filter( Boolean );

    function rememberElement( element ) {
        if ( state.trackedElementSet.has( element ) ) return;

        state.trackedElementSet.add( element );
        state.trackedElements.push( {
            element,
            styles: {
                position: element.style.getPropertyValue( 'position' ),
                top: element.style.getPropertyValue( 'top' ),
                right: element.style.getPropertyValue( 'right' ),
                bottom: element.style.getPropertyValue( 'bottom' ),
                left: element.style.getPropertyValue( 'left' ),
                width: element.style.getPropertyValue( 'width' ),
                height: element.style.getPropertyValue( 'height' ),
                visibility: element.style.getPropertyValue( 'visibility' )
            },
            priorities: {
                position: element.style.getPropertyPriority( 'position' ),
                top: element.style.getPropertyPriority( 'top' ),
                right: element.style.getPropertyPriority( 'right' ),
                bottom: element.style.getPropertyPriority( 'bottom' ),
                left: element.style.getPropertyPriority( 'left' ),
                width: element.style.getPropertyPriority( 'width' ),
                height: element.style.getPropertyPriority( 'height' ),
                visibility: element.style.getPropertyPriority( 'visibility' )
            }
        } );
    }

    for ( const element of allElements ) {
        const style = window.getComputedStyle( element );
        if ( style.position !== 'fixed' && style.position !== 'sticky' ) continue;
        if ( style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' ) continue;

        const rect = element.getBoundingClientRect();
        if ( rect.width < 40 || rect.height < 20 ) continue;

        const isBottomPinned = window.innerHeight - rect.bottom <= edgeThreshold && rect.top < window.innerHeight - edgeThreshold;
        const isWideFooter = isBottomPinned && rect.width >= window.innerWidth * 0.4;
        const isTopPinned = rect.top <= edgeThreshold && rect.bottom > edgeThreshold;
        const isWideHeader = isTopPinned && rect.width >= window.innerWidth * 0.4;
        rememberElement( element );

        if ( isWideHeader ) {
            if ( mode !== 'first' && mode !== 'single' ) {
                element.style.setProperty( 'visibility', 'hidden', 'important' );
            }
            continue;
        }

        if ( style.position === 'sticky' ) {
            element.style.setProperty( 'position', 'relative', 'important' );
            element.style.setProperty( 'top', 'auto', 'important' );
            element.style.setProperty( 'right', 'auto', 'important' );
            element.style.setProperty( 'bottom', 'auto', 'important' );
            element.style.setProperty( 'left', 'auto', 'important' );
            continue;
        }

        const documentTop = isWideFooter
            ? Math.max( 0, document.documentElement.scrollHeight - rect.height )
            : window.scrollY + rect.top;
        const documentLeft = window.scrollX + rect.left;

        element.style.setProperty( 'position', 'absolute', 'important' );
        element.style.setProperty( 'top', `${documentTop}px`, 'important' );
        element.style.setProperty( 'left', `${documentLeft}px`, 'important' );
        element.style.setProperty( 'right', 'auto', 'important' );
        element.style.setProperty( 'bottom', 'auto', 'important' );
        element.style.setProperty( 'width', `${rect.width}px`, 'important' );
        element.style.setProperty( 'height', `${rect.height}px`, 'important' );
    }

    return { normalizedCount: state.trackedElements.length };
}

function restoreStickyElementsForScreenshot() {
    const state = window.__infinityGauntletScreenshot;
    if ( !state ) return { restoredCount: 0 };

    for ( const item of state.trackedElements ) {
        for ( const [ property, value ] of Object.entries( item.styles ) ) {
            item.element.style.setProperty( property, value, item.priorities[ property ] );
        }
    }

    state.scrollbarStyle?.remove();

    const restoredCount = state.trackedElements.length;
    delete window.__infinityGauntletScreenshot;
    return { restoredCount, scrollX: state.scrollX, scrollY: state.scrollY };
}

function validateScreenshotDimensions( metrics ) {
    if (
        metrics.scrollWidth > MAX_SCREENSHOT_DIMENSION ||
        metrics.scrollHeight > MAX_SCREENSHOT_DIMENSION ||
        metrics.scrollWidth * metrics.scrollHeight > MAX_SCREENSHOT_AREA
    ) {
        throw new CaptureError( 'Page is too large to capture as a single screenshot', 'too-large' );
    }
}

async function getActiveCaptureTab() {
    const [ tab ] = await chrome.tabs.query( { active: true, currentWindow: true } );

    if ( typeof tab?.id !== 'number' || typeof tab?.windowId !== 'number' || !tab?.url ) {
        throw new Error( 'Could not get current tab' );
    }

    if ( isInternalUrl( tab.url ) ) {
        throw new Error( 'Cannot capture browser pages' );
    }

    return tab;
}

class CaptureError extends Error {
    constructor( message, reason, options ) {
        super( message, options );
        this.reason = reason;
    }
}

class CaptureInterruptedError extends CaptureError { }

function throwIfCancelled( capture ) {
    if ( capture.isCancelled ) throw new CaptureInterruptedError( CAPTURE_CANCELLED_MESSAGE, 'cancelled' );
}

async function saveCaptureStatus( captureStatus ) {
    try {
        if ( captureStatus ) {
            await chrome.storage.session.set( { [ CAPTURE_STATUS_KEY ]: captureStatus } );
        } else {
            await chrome.storage.session.remove( CAPTURE_STATUS_KEY );
        }
    } catch ( error ) {
        console.error( 'Service Worker: Error saving capture status:', error );
    }
}

async function reportCaptureProgress( capture, progress ) {
    if ( capture.isCancelled ) return;
    await saveRunningStatus( capture, progress );
}

async function saveRunningStatus( { tab, mode, frameId }, progress ) {
    await saveCaptureStatus( { state: 'running', tabId: tab.id, url: tab.url, mode, frameId, ...progress } );
}

function getCaptureFailureReason( error ) {
    if ( error instanceof CaptureError ) return error.reason;
    return isExpectedPermissionError( error ) ? 'not-allowed' : 'failed';
}

// Runs in the page. The messages keep the worker going, and start it again if the browser has stopped it,
// which is when it notices that the capture was lost.
function watchCaptureFromPage() {
    const checkIntervalMs = 2000;
    clearInterval( window.__infinityGauntletCaptureWatch );
    const watch = setInterval( async () => {
        let response = null;
        try {
            response = await chrome.runtime.sendMessage( { type: 'checkCapture' } );
        } catch {
            // The worker can stop before it answers, and then the next message starts it.
        }
        if ( response?.isCapturing === false || !chrome.runtime?.id ) clearInterval( watch );
    }, checkIntervalMs );
    window.__infinityGauntletCaptureWatch = watch;
}

async function restoreLostPage( { tabId, frameId } ) {
    try {
        const { scrollX, scrollY } = await waitForPage( executeInTab( tabId, restoreStickyElementsForScreenshot, [], frameId ) );
        if ( typeof scrollY === 'number' ) {
            await waitForPage( executeInTab( tabId, scrollPageForScreenshot, [ scrollX, scrollY ], frameId ) );
        }
    } catch ( error ) {
        console.warn( 'Service Worker: Could not restore the page of a lost capture:', error );
    }
}

// A running capture, and an image waiting to be downloaded, live in the worker's memory. A saved status that
// describes either one when the worker starts means that it was lost.
async function endLostCapture() {
    try {
        const stored = await chrome.storage.session.get( [ CAPTURE_STATUS_KEY ] );
        const lost = stored?.[ CAPTURE_STATUS_KEY ];
        if ( lost?.state !== 'running' ) {
            if ( lost?.fallbackDownloadId ) await saveCaptureStatus( null );
            return;
        }

        await restoreLostPage( lost );
        if ( lost.phase === 'cancelling' ) {
            await saveCaptureStatus( null );
            return;
        }
        const { tabId, url, mode } = lost;
        await saveCaptureStatus( { state: 'failed', tabId, url, mode, reason: 'lost', message: CAPTURE_LOST_MESSAGE } );
        await waitForPage( showCaptureNotice( tabId, CAPTURE_LOST_MESSAGE ) );
    } catch ( error ) {
        console.error( 'Service Worker: Error ending a lost capture:', error );
    }
}

function watchCaptureTab( tab ) {
    let wasSwitched = false;
    const handleActivated = ( { tabId, windowId } ) => {
        if ( windowId === tab.windowId && tabId !== tab.id ) wasSwitched = true;
    };
    chrome.tabs.onActivated.addListener( handleActivated );

    return {
        async assertActive() {
            let currentTab;
            try {
                currentTab = await chrome.tabs.get( tab.id );
            } catch ( error ) {
                throw new CaptureInterruptedError( TAB_CLOSED_MESSAGE, 'tab-closed', { cause: error } );
            }

            if ( wasSwitched || !currentTab.active || currentTab.windowId !== tab.windowId ) {
                throw new CaptureInterruptedError( TAB_SWITCHED_MESSAGE, 'tab-switched' );
            }
        },
        stop() {
            chrome.tabs.onActivated.removeListener( handleActivated );
        }
    };
}

async function captureTabTile( tab, captureTabWatcher ) {
    await captureTabWatcher.assertActive();
    try {
        return await chrome.tabs.captureVisibleTab( tab.windowId, { format: 'png' } );
    } finally {
        // captureVisibleTab records whichever tab is active, so discard the tile if that changed meanwhile.
        await captureTabWatcher.assertActive();
    }
}

function removeCaptureNotice( noticeId ) {
    document.getElementById( noticeId )?.remove();
}

function renderCaptureNotice( noticeId, message ) {
    const visibleDurationMs = 10000;
    document.getElementById( noticeId )?.remove();

    const host = document.createElement( 'div' );
    host.id = noticeId;
    host.style.cssText = 'all: initial; position: fixed; top: 16px; right: 16px; z-index: 2147483647;';

    const notice = document.createElement( 'div' );
    notice.setAttribute( 'role', 'alert' );
    notice.style.cssText = 'display: flex; align-items: flex-start; gap: 12px; max-width: 360px; padding: 12px 14px; color: #f3f4f6; background: #1f2937; border: 1px solid #818cf8; border-radius: 8px; box-shadow: 0 12px 28px rgba(0, 0, 0, 0.35); font: 14px/1.4 system-ui, sans-serif;';

    const text = document.createElement( 'span' );
    text.textContent = message;

    const dismissButton = document.createElement( 'button' );
    dismissButton.type = 'button';
    dismissButton.textContent = 'Dismiss';
    dismissButton.style.cssText = 'padding: 4px 8px; color: #111827; background: #818cf8; border: 0; border-radius: 6px; font: inherit; cursor: pointer;';
    dismissButton.addEventListener( 'click', () => host.remove() );

    notice.append( text, dismissButton );
    host.attachShadow( { mode: 'open' } ).append( notice );
    document.documentElement.append( host );

    const startDismissTimer = () => setTimeout( () => host.remove(), visibleDurationMs );
    if ( document.visibilityState === 'visible' ) {
        startDismissTimer();
    } else {
        document.addEventListener( 'visibilitychange', startDismissTimer, { once: true } );
    }
}

async function showCaptureNotice( tabId, message ) {
    try {
        await executeInTab( tabId, renderCaptureNotice, [ CAPTURE_NOTICE_ID, message ] );
    } catch ( error ) {
        console.error( 'Service Worker: Error showing capture notice:', error );
    }
}

async function ensureScreenshotOffscreenDocument() {
    const offscreenUrl = chrome.runtime.getURL( SCREENSHOT_OFFSCREEN_URL );

    if ( chrome.runtime.getContexts ) {
        const contexts = await chrome.runtime.getContexts( {
            contextTypes: [ 'OFFSCREEN_DOCUMENT' ],
            documentUrls: [ offscreenUrl ]
        } );

        if ( contexts.length > 0 ) return;
    }

    try {
        await chrome.offscreen.createDocument( {
            url: SCREENSHOT_OFFSCREEN_URL,
            reasons: [ 'BLOBS' ],
            justification: 'Stitch scrolling screenshot tiles into one PNG image.'
        } );
    } catch ( error ) {
        if ( !error?.message?.includes( 'Only a single offscreen document' ) ) throw error;
    }
}

async function stitchScreenshotTiles( payload ) {
    await ensureScreenshotOffscreenDocument();
    const response = await chrome.runtime.sendMessage( {
        type: 'stitchScreenshotTiles',
        payload
    } );

    if ( !response?.success ) {
        throw new Error( response?.error || 'Failed to stitch screenshot' );
    }

    return response.dataUrl;
}

async function downloadScreenshot( { dataUrl, title, createdAt } ) {
    return chrome.downloads.download( {
        url: dataUrl,
        filename: timeFormat.getScreenshotFilename( title, {
            date: new Date( createdAt ),
            includeTimestamp: await screenshotStore.shouldIncludeCaptureTime()
        } ),
        saveAs: false
    } );
}

async function openScreenshotReviewTab( sourceTab, screenshotId ) {
    const createProperties = {
        url: chrome.runtime.getURL( `${SCREENSHOT_REVIEW_PAGE}?id=${encodeURIComponent( screenshotId )}` ),
        active: true,
        windowId: sourceTab.windowId
    };

    if ( typeof sourceTab.index === 'number' ) {
        createProperties.index = sourceTab.index + 1;
    }

    const reviewTab = await chrome.tabs.create( createProperties );
    if ( typeof reviewTab?.id === 'number' ) {
        reviewTabScreenshotIds[ reviewTab.id ] = screenshotId;
    }
    return reviewTab;
}

async function storeScreenshotForReview( { dataUrl, title, pageUrl } ) {
    const record = await screenshotStore.createScreenshotLibraryItem( {
        dataUrl,
        title,
        hostname: new URL( pageUrl ).hostname,
        edits: []
    } );
    return record.id;
}

function createFallbackDownloadId() {
    return screenshotStore.createScreenshotId();
}

async function downloadCapturedScreenshotFallback( fallbackDownloadId ) {
    const fallback = fallbackCapturedScreenshots[ fallbackDownloadId ];
    if ( !fallback ) {
        return { success: false, error: 'Captured screenshot is no longer available for download.' };
    }

    await downloadScreenshot( fallback );
    delete fallbackCapturedScreenshots[ fallbackDownloadId ];
    await saveCaptureStatus( null );
    return { success: true };
}

async function captureFullPage( capture ) {
    const { tab } = capture;
    const metrics = await getScreenshotFrameMetrics( tab.id );
    const captureFrameId = metrics.captureFrameId || 0;
    capture.frameId = captureFrameId;
    validateScreenshotDimensions( metrics );

    const scrollPositions = buildScrollPositions(
        metrics.captureScrollHeight || metrics.scrollHeight,
        metrics.captureViewportHeight || metrics.viewportHeight
    );
    const tiles = [];
    const captureTabWatcher = watchCaptureTab( tab );
    let interruption = null;

    try {
        await executeInTab( tab.id, prepareStickyElementsForScreenshot, [ metrics.scrollX, metrics.scrollY ], captureFrameId );
        await executeInTab( tab.id, scrollPageForScreenshot, [ 0, 0 ], captureFrameId );
        await wait( SCREENSHOT_CAPTURE_DELAY_MS );

        for ( let index = 0; index < scrollPositions.length; index++ ) {
            await reportCaptureProgress( capture, {
                phase: 'capturing',
                position: index + 1,
                total: scrollPositions.length
            } );
            const y = scrollPositions[ index ];
            const mode = scrollPositions.length === 1
                ? 'single'
                : index === 0
                ? 'first'
                : index === scrollPositions.length - 1
                    ? 'last'
                    : 'middle';

            const scrollResult = await executeInTab( tab.id, scrollPageForScreenshot, [ 0, y ], captureFrameId );
            await executeInTab( tab.id, setStickyElementsForScreenshot, [ mode ], captureFrameId );
            await wait( SCREENSHOT_CAPTURE_DELAY_MS );

            const captureScrollResult = await executeInTab( tab.id, getScreenshotScrollPosition, [], captureFrameId );
            throwIfCancelled( capture );
            const dataUrl = await captureTabTile( tab, captureTabWatcher );
            tiles.push( {
                dataUrl,
                x: captureScrollResult?.scrollX ?? scrollResult?.scrollX ?? 0,
                y: captureScrollResult?.scrollY ?? scrollResult?.scrollY ?? y,
                mode
            } );
        }
    } catch ( error ) {
        if ( !( error instanceof CaptureInterruptedError ) ) throw error;
        interruption = error;
    } finally {
        captureTabWatcher.stop();
        try {
            await executeInTab( tab.id, restoreStickyElementsForScreenshot, [], captureFrameId );
            await executeInTab( tab.id, scrollPageForScreenshot, [ metrics.scrollX, metrics.scrollY ], captureFrameId );
        } catch ( error ) {
            console.error( 'Service Worker: Error restoring page after screenshot:', error );
        }
    }

    if ( interruption ) throw interruption;

    await reportCaptureProgress( capture, { phase: 'saving' } );
    const dataUrl = await stitchScreenshotTiles( {
        metrics,
        tiles
    } );
    return saveCapture( capture, { dataUrl, title: metrics.title, tileCount: tiles.length } );
}

async function captureVisibleArea( capture ) {
    const { tab } = capture;
    const captureTabWatcher = watchCaptureTab( tab );
    let dataUrl;
    try {
        dataUrl = await captureTabTile( tab, captureTabWatcher );
    } finally {
        captureTabWatcher.stop();
    }
    return saveCapture( capture, { dataUrl, title: tab.title || 'page', tileCount: 1 } );
}

async function saveCapture( capture, { dataUrl, title, tileCount } ) {
    throwIfCancelled( capture );
    let screenshotId;
    try {
        screenshotId = await storeScreenshotForReview( { dataUrl, title, pageUrl: capture.tab.url } );
    } catch ( error ) {
        console.error( 'Service Worker: Error saving screenshot to library:', error );
        const fallbackDownloadId = createFallbackDownloadId();
        fallbackCapturedScreenshots[ fallbackDownloadId ] = {
            dataUrl,
            title,
            createdAt: Date.now()
        };
        return {
            success: false,
            error: 'Failed to save screenshot to the library.',
            storageError: true,
            canDownloadCapturedPng: true,
            fallbackDownloadId,
            tileCount
        };
    }

    const reviewTab = await openScreenshotReviewTab( capture.tab, screenshotId );

    return {
        success: true,
        screenshotId,
        reviewTabId: reviewTab?.id,
        tileCount
    };
}

const CAPTURE_MODES = {
    'full-page': captureFullPage,
    'visible-area': captureVisibleArea
};

async function saveCaptureFailure( { tab, mode }, failure ) {
    await saveCaptureStatus( { state: 'failed', tabId: tab.id, url: tab.url, mode, ...failure } );
}

async function handleCaptureError( capture, error ) {
    const isCancelled = error instanceof CaptureError && error.reason === 'cancelled';
    if ( isCancelled ) {
        await saveCaptureStatus( null );
    } else {
        await saveCaptureFailure( capture, { reason: getCaptureFailureReason( error ), message: error.message } );
    }

    if ( !( error instanceof CaptureInterruptedError ) ) throw error;
    if ( !isCancelled ) await showCaptureNotice( capture.tab.id, error.message );
    return { success: false, error: error.message };
}

async function runCapture( capture ) {
    try {
        await reportCaptureProgress( capture, { phase: 'starting' } );
        await executeInTab( capture.tab.id, removeCaptureNotice, [ CAPTURE_NOTICE_ID ] );
        await executeInTab( capture.tab.id, watchCaptureFromPage );
        const result = await CAPTURE_MODES[ capture.mode ]( capture );
        if ( result.success ) {
            await saveCaptureStatus( null );
        } else {
            const { error, fallbackDownloadId } = result;
            await saveCaptureFailure( capture, { reason: 'not-saved', message: error, fallbackDownloadId } );
        }
        return result;
    } catch ( error ) {
        return handleCaptureError( capture, error );
    }
}

async function captureScreenshot( mode ) {
    if ( !Object.hasOwn( CAPTURE_MODES, mode ) ) return { success: false, error: 'Unknown capture mode' };
    await lostCaptureEnded;
    if ( activeCapture ) return { success: false, error: 'Another capture is already running.' };

    const capture = { mode, tab: null, frameId: 0, isCancelled: false };
    activeCapture = capture;
    try {
        capture.tab = await getActiveCaptureTab();
        return await runCapture( capture );
    } finally {
        activeCapture = null;
    }
}

// Nothing is open to show the outcome of a shortcut, so a failure is reported on the page itself.
async function captureFromShortcut() {
    if ( activeCapture || !await isToolOn( SCREENSHOTS_TOOL ) ) return;

    let failure = null;
    try {
        const result = await captureScreenshot( 'full-page' );
        if ( result.storageError ) failure = `${result.error} Open the Infinity Gauntlet popup here to download it.`;
    } catch ( error ) {
        failure = error.message;
    }
    if ( !failure ) return;

    const [ tab ] = await chrome.tabs.query( { active: true, currentWindow: true } );
    if ( tab?.url && !isInternalUrl( tab.url ) ) await showCaptureNotice( tab.id, failure );
}

async function cancelCapture() {
    if ( !activeCapture?.tab ) return { success: false, error: 'No capture is running.' };

    activeCapture.isCancelled = true;
    await saveRunningStatus( activeCapture, { phase: 'cancelling' } );
    return { success: true };
}

chrome.runtime.onMessage.addListener( ( message, sender, sendResponse ) => {
    handleMessage( message )
        .then( sendResponse )
        .catch( error => {
            if ( !isExpectedPermissionError( error ) ) {
                console.error( 'Service Worker: Message handler error:', error );
            }
            sendResponse( { success: false, error: error.message } );
        } );
    return true;
} );

async function handleMessage( message ) {
    await bypassesReady;
    const { type, url, key, minutes, tabId, mode, fallbackDownloadId } = message;

    switch ( type ) {
        case 'getBlockedUrls':
            return { success: true, urls: await getBlockedUrls() };

        case 'getBlockingStatus':
            return getBlockingStatus( url );

        case 'addUrl':
            return addBlockedUrl( url );

        case 'removeUrl':
            return removeBlockedUrl( url );

        case 'blockFromTab':
            return blockFromTab( url );

        case 'undoBlock':
            return undoBlock( url );

        case 'addBypass':
            return { success: await addBypass( url, minutes ) };

        case 'getAllowances':
            return { success: true, allowances: getAllowances() };

        case 'endBypass':
            await endBypass( { url, key } );
            return { success: true };

        case 'goBack':
            await goBack( tabId );
            return { success: true };

        case 'captureScreenshot':
            return captureScreenshot( mode );

        case 'cancelCapture':
            return cancelCapture();

        case 'checkCapture':
            await lostCaptureEnded;
            return { success: true, isCapturing: activeCapture !== null };

        case 'downloadCapturedScreenshotFallback':
            return downloadCapturedScreenshotFallback( fallbackDownloadId );

        default:
            return { success: false, error: `Unknown message type: ${type}` };
    }
}

// A blocked page counts as the address it stands for.
async function isStillBlocked( url ) {
    const address = isBlockedPage( url ) ? new URL( url ).searchParams.get( 'url' ) : url;
    if ( !address || isInternalUrl( address ) ) return false;
    return findEntriesInForce( address, await getBlockedUrls() ).length > 0 && await isToolOn( BLOCKING_TOOL );
}

// With nothing left to go back to, a tab opened from a link closes, and any other shows a new tab page.
async function leaveTab( tabId ) {
    const { openerTabId } = await chrome.tabs.get( tabId );
    if ( typeof openerTabId === 'number' ) await chrome.tabs.remove( tabId );
    else await chrome.tabs.update( tabId, { url: NEW_TAB_PAGE } );
}

// Pages visited while a site was allowed are blocked again now. handleNavigationStart calls this again for each,
// so they are passed without loading.
async function goBack( tabId, skippedUrl = null ) {
    tabsGoingBack.set( tabId, { skippedUrl, endsAt: performance.now() + GOING_BACK_LIMIT_MS } );
    try {
        await chrome.tabs.goBack( tabId );
    } catch {
        await leaveTab( tabId );
    }
}

function getGoingBack( tabId ) {
    const goingBack = tabsGoingBack.get( tabId );
    if ( goingBack && goingBack.endsAt > performance.now() ) return goingBack;
    tabsGoingBack.delete( tabId );
    return null;
}

async function handleNavigationStart( { frameId, tabId, url } ) {
    if ( frameId !== 0 ) return;

    try {
        await bypassesReady;
        if ( getGoingBack( tabId ) ) {
            if ( await isStillBlocked( url ) ) await goBack( tabId, url );
            return;
        }
        if ( isInternalUrl( url ) || !await isStillBlocked( url ) ) return;

        const tab = await chrome.tabs.get( tabId );
        // From the blocked page this is often the Back button. Stopping it here would leave the tab stuck on
        // the same spot, so handleNavigation replaces the page as soon as it arrives.
        if ( isBlockedPage( tab.url ) ) return;
        if ( tab.url === url ) await replaceWithBlockedPage( tabId, url );
        else await chrome.tabs.update( tabId, { url: getBlockedPageUrl( url ) } );
    } catch ( error ) {
        console.error( 'Service Worker: Navigation handler error:', error );
    }
}

// The tab has arrived, by loading the page or by moving within it.
async function handleNavigation( { frameId, tabId, url } ) {
    if ( frameId !== 0 ) return;

    try {
        await bypassesReady;
        if ( !await isStillBlocked( url ) ) {
            tabsGoingBack.delete( tabId );
            return;
        }
        if ( isBlockedPage( url ) || getGoingBack( tabId )?.skippedUrl === url ) return;
        await replaceWithBlockedPage( tabId, url );
    } catch ( error ) {
        console.error( 'Service Worker: Navigation handler error:', error );
    }
}

chrome.webNavigation.onBeforeNavigate.addListener( handleNavigationStart );
// Server redirects only reveal their final address once the navigation commits.
chrome.webNavigation.onCommitted.addListener( handleNavigation );
chrome.webNavigation.onHistoryStateUpdated.addListener( handleNavigation );
chrome.webNavigation.onReferenceFragmentUpdated.addListener( handleNavigation );

if ( chrome.tabs?.onRemoved ) {
    chrome.tabs.onRemoved.addListener( tabId => {
        tabsGoingBack.delete( tabId );
        const screenshotId = reviewTabScreenshotIds[ tabId ];
        if ( !screenshotId ) return;

        delete reviewTabScreenshotIds[ tabId ];
    } );
}

chrome.alarms.onAlarm.addListener( async ( { name } ) => {
    if ( name !== BYPASS_ALARM ) return;
    await bypassesReady;
    await cleanupExpiredBypassesAndBlockTabs();
} );

chrome.storage.onChanged.addListener( async ( changes, areaName ) => {
    const change = changes[ toolState.getToolKey( BLOCKING_TOOL ) ];
    if ( areaName !== 'sync' || !change ) return;
    await bypassesReady;
    await handleBlockingSwitch( change.newValue !== false );
} );

chrome.commands.onCommand.addListener( async command => {
    if ( command === CAPTURE_COMMAND ) await captureFromShortcut();
} );

// Starts the worker with the browser, so `initialize` runs before anything else needs it.
chrome.runtime.onStartup.addListener( () => { } );

async function initialize() {
    await bypassesReady;
    await resumeBypasses();
    await getBlockedUrls();
}

const bypassesReady = loadBypasses();
const lostCaptureEnded = endLostCapture();
initialize();

if ( typeof module !== 'undefined' && module.exports ) {
    module.exports = {
        getBlockedUrls,
        saveBlockedUrls,
        validateUrl,
        isDuplicate,
        isUrlBlocked,
        isExpectedPermissionError,
        handleMessage,
        handleNavigation,
        handleNavigationStart,
        initialize,
        endLostCapture,
        watchCaptureFromPage,
        addBypass,
        loadBypasses,
        removeExpiredBypasses,
        cleanupExpiredBypassesAndBlockTabs,
        blockMatchingTabs,
        startBypassExpirationChecker,
        stopBypassExpirationChecker,
        formatBadgeTime,
        getShortestBypassRemaining,
        updateBadge,
        startBadgeUpdate,
        stopBadgeUpdate,
        buildScrollPositions,
        captureScreenshot,
        storeScreenshotForReview,
        openScreenshotReviewTab,
        downloadScreenshot,
        downloadCapturedScreenshotFallback,
        getReviewTabScreenshotIds: () => ( { ...reviewTabScreenshotIds } ),
        getFallbackCapturedScreenshots: () => ( { ...fallbackCapturedScreenshots } ),
        getScreenshotPageMetrics,
        prepareStickyElementsForScreenshot,
        setStickyElementsForScreenshot,
        restoreStickyElementsForScreenshot,
        renderCaptureNotice,
        removeCaptureNotice,
        getBypassCache: () => bypassCache,
        resetBypassCache: () => { bypassCache = {}; },
        getBlockedUrlsCache: () => [ ...blockedUrlsCache ],
        resetBlockedUrlsCache: () => { blockedUrlsCache = []; },
        STORAGE_KEY,
        getBypassCheckInterval: () => bypassCheckInterval,
        getBadgeUpdateInterval: () => badgeUpdateInterval
    };
}
