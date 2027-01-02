const STORAGE_KEY = 'blockedUrls';
const INTERNAL_URL_PREFIXES = [ 'chrome://', 'chrome-extension://', 'about:' ];
const OFFSCREEN_URL = 'src/screenshot-stitcher.html';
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
const PAGE_CHANGED_MESSAGE = 'Capture stopped because the page changed while it was being captured. Nothing was saved. Try again.';
const MAX_GROWN_HEIGHT_PX = 20000;
const MORE_CONTENT_WAIT_MS = 500;
const GROWING_LIST_WAIT_MS = 2500;
const MORE_CONTENT_CHECK_MS = 100;
const END_PARTS_DELAY_MS = 80;
const MAX_HIDDEN_PX = 1;
const GOING_BACK_LIMIT_MS = 5000;
const BYPASSES_KEY = 'allowedUntil';
const BYPASS_ALARM = 'end-allowed-time';
const BLOCKING_TOOL = 'blocking';
const SCREENSHOTS_TOOL = 'screenshots';
const CAPTURE_COMMAND = 'capture-page';
const TAB_CLOSED_MESSAGE = 'Capture stopped because the tab was closed. Nothing was saved.';
// Pages report every few seconds, so a larger report is a page that was asleep or a mistake.
const MAX_ACTIVITY_REPORT_MS = 30000;
const ACTIVITY_MEMORY_MS = 60000;
// Tabs where a Spend site was opened with Continue. Kept in session storage, so a restarted worker still knows.
const SPEND_TABS_KEY = 'earnedTimeSpendTabs';
let earnedTimeQueue = Promise.resolve();
let recentSpending = [];
let recentEarning = [];
let spendTabs = null;
let frontTabId = null;
const tabsLeftFront = new Map();
let blockedUrlsCache = [];
let bypassCache = {};
let bypassCheckInterval = null;
let badgeUpdateInterval = null;
let recentBlock = null;
let lastClockCheck = null;
let activeCapture = null;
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

let darkMode = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletDarkMode : undefined;

if ( !darkMode && typeof importScripts === 'function' ) {
    importScripts( 'dark-mode.js' );
    darkMode = globalThis.InfinityGauntletDarkMode;
}

if ( !darkMode && typeof require !== 'undefined' ) {
    darkMode = require( './dark-mode' );
}

let earnedTime = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletEarnedTime : undefined;

if ( !earnedTime && typeof importScripts === 'function' ) {
    importScripts( 'utils/earned-time.js' );
    earnedTime = globalThis.InfinityGauntletEarnedTime;
}

if ( !earnedTime && typeof require !== 'undefined' ) {
    earnedTime = require( './utils/earned-time' );
}

let miniPlayerLayout = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletMiniPlayerLayout : undefined;

if ( !miniPlayerLayout && typeof importScripts === 'function' ) {
    importScripts( 'youtube-settings.js', 'mini-player-layout.js' );
    miniPlayerLayout = globalThis.InfinityGauntletMiniPlayerLayout;
}

if ( !miniPlayerLayout && typeof require !== 'undefined' ) {
    miniPlayerLayout = require( './mini-player-layout' );
}

let captureFrames = typeof globalThis !== 'undefined' ? globalThis.InfinityGauntletCaptureFrames : undefined;

if ( !captureFrames && typeof importScripts === 'function' ) {
    importScripts( 'capture-frames.js' );
    captureFrames = globalThis.InfinityGauntletCaptureFrames;
}

if ( !captureFrames && typeof require !== 'undefined' ) {
    captureFrames = require( './capture-frames' );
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

// The prefix keeps these apart from allowances saved for a hostname by earlier versions.
function getBypassKey( entry ) {
    return `entry:${entry.trim().toLowerCase()}`;
}

function getEntryBypass( entry ) {
    const bypass = bypassCache[ getBypassKey( entry ) ];
    return bypass?.expiresAt > Date.now() ? bypass : null;
}

// The most specific rule decides a page, so a narrower Earn or Spend site takes a page out of a wider block.
function findBlockingEntries( url, blockedUrls, earned ) {
    const matching = findMatchingEntries( url, blockedUrls );
    if ( matching.length === 0 || !earned?.groups.length ) return matching;
    return earnedTime.resolveSite( url.trim(), earned.groups, matching )?.role === 'block' ? matching : [];
}

function findEntriesInForce( url, blockedUrls, earned ) {
    return findBlockingEntries( url, blockedUrls, earned ).filter( entry => !getEntryBypass( entry ) );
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
    await setSpendTab( tabId, false ).catch( error => console.error( 'Service Worker: Error ending a tab\u2019s spending:', error ) );
    try {
        await replaceInTab( tabId, url, blockedPageUrl );
    } catch {
        // A page that is asleep, busy or closed to extensions can still be sent elsewhere.
        const tab = await chrome.tabs.get( tabId );
        if ( tab.url === url ) await chrome.tabs.update( tabId, { url: blockedPageUrl } );
    }
}

async function blockTab( { id, url }, blockedUrls, endedBypasses, earned ) {
    if ( !url || isInternalUrl( url ) ) return;

    const entries = findEntriesInForce( url, blockedUrls, earned );
    if ( entries.length === 0 && !isOutOfEarnedTime( url, earned ) ) return;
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
        const [ tabs, earned ] = await Promise.all( [ chrome.tabs.query( {} ), readEarnedTime() ] );
        await Promise.all( tabs.map( tab => blockTab( tab, blockedUrls, endedBypasses, earned ) ) );
    } catch ( error ) {
        console.error( 'Service Worker: Error blocking matching tabs:', error );
    }
}

// Blocked pages see these changes themselves and open their site when nothing blocks it any more.
async function handleBlockingSwitch( isOn ) {
    if ( isOn ) await blockMatchingTabs( await getBlockedUrls() );
    else await removeUnneededBypasses( [] );
}

function describeGroupSite( { entry, group, role } ) {
    const label = role === 'spend' ? earnedTime.LABELS.spendSite : earnedTime.LABELS.earnSite;
    return `${entry} is ${role === 'earn' ? 'an' : 'a'} ${label} in ${group.name}`;
}

// A rule can't be both a hard block and a group site. `replaceGroupSites` takes the overlapping sites out of their
// groups; without it the block isn't added and the answer lists them, so the page can ask which to keep.
async function makeRoomForBlock( entry, replaceGroupSites ) {
    const settings = await chrome.storage.sync.get( [ earnedTime.GROUPS_KEY ] );
    const groups = earnedTime.readGroups( settings );
    const overlapping = earnedTime.findSameSites( entry, groups );
    if ( overlapping.length === 0 ) return null;
    if ( replaceGroupSites ) {
        await chrome.storage.sync.set( { [ earnedTime.GROUPS_KEY ]: earnedTime.removeSameSites( groups, [ entry ] ) } );
        return null;
    }
    return {
        success: false,
        error: `${overlapping.map( describeGroupSite ).join( '; ' )}.`,
        groupSites: overlapping.map( ( { entry: site, group, role } ) => ( { entry: site, groupName: group.name, role } ) )
    };
}

async function addBlockedUrl( url, { beforeBlocking = async () => { }, replaceGroupSites = false } = {} ) {
    if ( !validateUrl( url ) ) return { success: false, error: 'Please enter a valid URL' };

    const trimmedUrl = url.trim();
    const currentUrls = await getBlockedUrls();
    if ( isDuplicate( trimmedUrl, currentUrls ) ) return { success: false, error: 'This URL is already blocked' };
    const clash = await makeRoomForBlock( trimmedUrl, replaceGroupSites );
    if ( clash ) return clash;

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
    const [ blockedUrls, earned ] = await Promise.all( [ getBlockedUrls(), readEarnedTime() ] );
    const matches = findBlockingEntries( url, blockedUrls, earned );
    const undo = getUndoableBlock();
    const described = describeEarnedTime( url, earned );
    return {
        success: true,
        isOn: await isToolOn( BLOCKING_TOOL ),
        matches,
        inForce: findEntriesInForce( url, blockedUrls, earned ),
        bypass: getActiveBypass( matches ),
        undo: undo && matches.includes( undo.entry ) ? undo : null,
        earnedTime: described
    };
}

// ---------- earned time ----------

async function readEarnedTime() {
    try {
        const [ settings, stored ] = await Promise.all( [
            chrome.storage.sync.get( [ earnedTime.GROUPS_KEY, STORAGE_KEY ] ),
            chrome.storage.local.get( [ earnedTime.BALANCES_KEY ] )
        ] );
        const groups = earnedTime.readGroups( settings );
        return {
            groups,
            blockedUrls: settings?.[ STORAGE_KEY ] || [],
            state: migrateBalances( stored?.[ earnedTime.BALANCES_KEY ] || {}, groups, Date.now() )
        };
    } catch ( error ) {
        console.error( 'Service Worker: Error reading earned time:', error );
        return { groups: [], blockedUrls: [], state: {} };
    }
}

// Saved balances from before the balance was one signed figure are read as that figure, and saved that way
// with the next change.
function migrateBalances( saved, groups, now ) {
    const state = { ...saved };
    for ( const group of groups ) {
        if ( state[ group.id ] ) state[ group.id ] = earnedTime.migrateGroupState( state[ group.id ], group, now );
    }
    return state;
}


function getGroupBalance( state, group, now = Date.now() ) {
    return earnedTime.getBalanceMs( earnedTime.readGroupState( state, group.id ), group, now );
}

// Null when the address is no group's Earn or Spend site. A Spend site's balance is what all its groups hold.
function describeEarnedTime( url, { groups, blockedUrls, state } ) {
    const found = typeof url === 'string' ? earnedTime.findSiteGroups( url, groups, blockedUrls ) : null;
    if ( !found ) return null;
    const described = found.groups.map( group => ( {
        id: group.id,
        name: group.name,
        earnSites: group.earnSites,
        rate: earnedTime.describeRate( group ),
        balanceMs: getGroupBalance( state, group ),
        loanMs: earnedTime.readGroupState( state, group.id ).loanMs
    } ) );
    const balanceMs = described.reduce( ( total, group ) => total + group.balanceMs, 0 );
    const remainingMs = found.role === 'spend' ? getSpendableMs( state, found.groups ) : null;
    const isOut = found.role === 'spend' && remainingMs <= 0;
    const lender = isOut ? findLender( state, found.groups ) : null;
    return {
        role: found.role, groups: described, balanceMs, remainingMs, isOut, lenderId: lender?.group.id || null, borrowMinutes: lender?.minutes || []
    };
}

function getSpendableMs( state, groups, now = Date.now() ) {
    return groups.reduce( ( total, group ) => total + earnedTime.getSpendableMs( earnedTime.readGroupState( state, group.id ), group, now ), 0 );
}

// The first group, in the order of the settings, that can borrow now, with the minutes it can borrow.
function findLender( state, groups, now = Date.now() ) {
    for ( const group of groups ) {
        const minutes = earnedTime.getBorrowMinutes( earnedTime.readGroupState( state, group.id ), group, now );
        if ( minutes.length > 0 ) return { group, minutes };
    }
    return null;
}

// Only for a Spend site with nothing left to spend.
function borrowEarnedTime( url, minutes ) {
    const task = earnedTimeQueue.then( async () => {
        const earned = await readEarnedTime();
        const described = describeEarnedTime( url, earned );
        if ( !described?.isOut ) return { success: false, error: 'This site still has earned time.' };
        const lender = earned.groups.find( group => group.id === described.lenderId );
        if ( !lender ) return { success: false, error: 'Earn back to 0:00 before borrowing again.' };
        if ( !described.borrowMinutes.includes( minutes ) ) return { success: false, error: 'You can\u2019t borrow that much.' };
        const state = { ...earned.state };
        state[ lender.id ] = earnedTime.borrow( earnedTime.readGroupState( state, lender.id ), minutes );
        await chrome.storage.local.set( { [ earnedTime.BALANCES_KEY ]: state } );
        return { success: true, groupName: lender.name };
    } );
    earnedTimeQueue = task.catch( () => { } );
    return task;
}

function isOutOfEarnedTime( url, earned ) {
    return Boolean( earned && describeEarnedTime( url, earned )?.isOut );
}

function getEarnedBalances( { groups, state } ) {
    return {
        balances: Object.fromEntries( groups.map( group => [ group.id, getGroupBalance( state, group ) ] ) ),
        loans: Object.fromEntries( groups.map( group => [ group.id, earnedTime.readGroupState( state, group.id ).loanMs ] ) )
    };
}

// Reports from several tabs change the same balances, so they take turns. `miniPlayerMs` is the part of
// `activeMs` that a video played in the mini player; the rest counts only for the tab in front.
function recordActivity( { url, activeMs, miniPlayerMs = 0 }, sender ) {
    const task = earnedTimeQueue.then( () => applyActivity( getSenderAddress( sender, url ), { activeMs, miniPlayerMs }, sender?.tab?.id ) );
    earnedTimeQueue = task.catch( () => { } );
    return task;
}

// `sender.url` keeps the address the page loaded with, even after the page changes it in place, as YouTube
// does with `&pp=`. The tab's own address follows those changes.
function getSenderAddress( sender, url ) {
    if ( sender?.frameId === 0 && sender.tab?.url ) return sender.tab.url;
    return sender?.url || url;
}

function isValidReport( url, { activeMs, miniPlayerMs } ) {
    return typeof url === 'string' && Number.isFinite( activeMs ) && Number.isFinite( miniPlayerMs ) &&
        miniPlayerMs >= 0 && activeMs >= miniPlayerMs;
}

async function applyActivity( url, report, tabId ) {
    if ( !isValidReport( url, report ) ) return { success: false, error: 'The activity report is not valid' };
    if ( !await isToolOn( BLOCKING_TOOL ) ) return { success: true, role: null, remainingMs: null };

    const { groups, blockedUrls, state: saved } = await readEarnedTime();
    const found = earnedTime.findSiteGroups( url, groups, blockedUrls );
    if ( !found ) return { success: true, role: null, remainingMs: null };

    const now = Date.now();
    const frontMs = await getFrontMs( tabId, report.activeMs - report.miniPlayerMs, now );
    const ms = Math.min( report.miniPlayerMs + frontMs, MAX_ACTIVITY_REPORT_MS );
    // Groups that were deleted leave their balances behind otherwise.
    const state = Object.fromEntries( groups.map( group => [ group.id, earnedTime.readGroupState( saved, group.id ) ] ) );
    // A tab that hasn't pressed Continue on the page's question spends nothing.
    const isAsking = found.role === 'spend' && !await isSpendTab( tabId );
    if ( ms > 0 && !isAsking ) {
        changeBalances( state, found, ms, now );
        await chrome.storage.local.set( { [ earnedTime.BALANCES_KEY ]: state } );
    }

    const balances = found.groups.map( group => ( {
        name: group.name, balanceMs: getGroupBalance( state, group, now ), loanMs: state[ group.id ].loanMs
    } ) );
    const balanceMs = balances.reduce( ( total, group ) => total + group.balanceMs, 0 );
    if ( found.role === 'earn' ) {
        const [ group ] = found.groups;
        return { success: true, role: 'earn', remainingMs: null, balanceMs, groups: balances, rate: group.spendMinutes / group.earnMinutes };
    }
    const remainingMs = getSpendableMs( state, found.groups, now );
    if ( remainingMs <= 0 && typeof tabId === 'number' ) await blockSpentTab( tabId, url );
    return { success: true, role: 'spend', remainingMs, balanceMs, groups: balances, ...( isAsking && { isAsking } ) };
}

function changeBalances( state, found, ms, now ) {
    forgetOldActivity( now );
    if ( found.role === 'earn' ) {
        const [ group ] = found.groups;
        state[ group.id ] = earnOutsideSpending( state[ group.id ], group, ms, now );
        return;
    }
    const spent = earnedTime.spend( found.groups.map( group => ( { group, state: state[ group.id ] } ) ), ms, now );
    found.groups.forEach( ( group, index ) => { state[ group.id ] = spent[ index ]; } );
    takeBackEarning( state, [ now - ms, now ] );
}

// ---------- which tab is in front ----------

async function findFrontTab() {
    const windows = await chrome.windows.getAll();
    const focused = windows?.find( window => window.focused );
    if ( !focused ) return null;
    const [ tab ] = await chrome.tabs.query( { active: true, windowId: focused.id } );
    return tab?.id ?? null;
}

async function followFrontTab() {
    const next = await findFrontTab();
    const now = Date.now();
    if ( frontTabId !== null && next !== frontTabId ) tabsLeftFront.set( frontTabId, now );
    if ( next !== null ) tabsLeftFront.delete( next );
    frontTabId = next;
    for ( const [ id, leftAt ] of tabsLeftFront ) {
        if ( leftAt < now - ACTIVITY_MEMORY_MS ) tabsLeftFront.delete( id );
    }
    return next;
}

function noteFrontTabChange() {
    followFrontTab().catch( error => console.error( 'Service Worker: Error finding the tab in front:', error ) );
}

// A page can only guess whether it is in front, so the browser decides. A page reports a few seconds late,
// so time up to the moment its tab left the front still counts.
async function getFrontMs( tabId, frontMs, now ) {
    if ( !( frontMs > 0 ) || typeof tabId !== 'number' ) return 0;
    try {
        if ( await followFrontTab() === tabId ) return frontMs;
    } catch ( error ) {
        console.error( 'Service Worker: Error finding the tab in front:', error );
        return 0;
    }
    const leftAt = tabsLeftFront.get( tabId );
    return leftAt ? Math.min( frontMs, Math.max( 0, leftAt - ( now - frontMs ) ) ) : 0;
}

// ---------- asking before spending ----------

async function readSpendTabs() {
    if ( spendTabs ) return spendTabs;
    try {
        const stored = await chrome.storage.session.get( [ SPEND_TABS_KEY ] );
        spendTabs = spendTabs || new Set( Array.isArray( stored?.[ SPEND_TABS_KEY ] ) ? stored[ SPEND_TABS_KEY ] : [] );
    } catch ( error ) {
        console.error( 'Service Worker: Error reading the tabs spending earned time:', error );
        spendTabs = spendTabs || new Set();
    }
    return spendTabs;
}

async function isSpendTab( tabId ) {
    return typeof tabId === 'number' && ( await readSpendTabs() ).has( tabId );
}

async function setSpendTab( tabId, isSpending ) {
    if ( typeof tabId !== 'number' ) return;
    const tabs = await readSpendTabs();
    if ( tabs.has( tabId ) === isSpending ) return;
    if ( isSpending ) tabs.add( tabId );
    else tabs.delete( tabId );
    await chrome.storage.session.set( { [ SPEND_TABS_KEY ]: [ ...tabs ] } );
}

// A tab asks when it comes to a Spend site from anywhere else, including the Blocked Page and a reload, and not
// while it moves between Spend sites.
async function followSpendSession( tabId, url, transitionType ) {
    if ( !await isSpendTab( tabId ) ) return;
    const isLeaving = isBlockedPage( url ) || transitionType === 'reload' ||
        describeEarnedTime( url, await readEarnedTime() )?.role !== 'spend';
    if ( isLeaving ) await setSpendTab( tabId, false );
}

async function confirmSpending( tabId ) {
    if ( typeof tabId !== 'number' ) return { success: false, error: 'Only a tab can spend earned time.' };
    await setSpendTab( tabId, true );
    return { success: true };
}

// While a Spend site is in use nothing is earned, even when an Earn site is busy at the same moment, such as
// a video in the mini player beside a course. Tabs report at different moments, so whichever report
// arrives second settles it. These are kept in memory only: pages report often enough to keep the worker awake.
function forgetOldActivity( now ) {
    recentSpending = recentSpending.filter( ( [ , end ] ) => end > now - ACTIVITY_MEMORY_MS );
    recentEarning = recentEarning.filter( ( { end } ) => end > now - ACTIVITY_MEMORY_MS );
}

function earnOutsideSpending( groupState, group, activeMs, now ) {
    const newMs = earnedTime.getNewMs( activeMs, groupState.lastEarnAt, now );
    const period = [ now - newMs, now ];
    const earnMs = Math.max( 0, newMs - earnedTime.getOverlapMs( period, recentSpending ) );
    const before = earnedTime.getEarnedMs( groupState, group, now );
    const next = earnedTime.earn( groupState, group, earnMs, now );
    const added = earnedTime.getEarnedMs( next, group, now ) - before;
    if ( added > 0 ) recentEarning.push( { groupId: group.id, start: period[ 0 ], end: now, perMs: added / newMs, left: added } );
    return next;
}

function takeBackEarning( state, period ) {
    const kept = [];
    for ( const earning of recentEarning ) {
        const overlapMs = earnedTime.getOverlapMs( [ earning.start, earning.end ], [ period ] );
        if ( overlapMs <= 0 || !state[ earning.groupId ] ) {
            kept.push( earning );
            continue;
        }
        const takenMs = Math.min( earning.left, overlapMs * earning.perMs );
        state[ earning.groupId ] = earnedTime.unearn( state[ earning.groupId ], takenMs );
        const rest = { ...earning, left: earning.left - takenMs };
        if ( period[ 0 ] > earning.start ) kept.push( { ...rest, end: period[ 0 ] } );
        if ( period[ 1 ] < earning.end ) kept.push( { ...rest, start: period[ 1 ] } );
    }
    recentEarning = kept;
    recentSpending.push( period );
}

// The tab is blocked at the address it shows now, which may have changed since its page reported.
async function blockSpentTab( tabId, url ) {
    try {
        const { url: current } = await chrome.tabs.get( tabId );
        if ( current && current !== url && !isOutOfEarnedTime( current, await readEarnedTime() ) ) return;
        await replaceWithBlockedPage( tabId, current || url );
    } catch ( error ) {
        console.error( 'Service Worker: Error blocking a tab whose earned time ran out:', error );
    }
}

function wait( ms ) {
    return new Promise( resolve => setTimeout( resolve, ms ) );
}

function getScrollStep( viewportHeight ) {
    const overlap = Math.min( SCREENSHOT_TILE_OVERLAP_PX, Math.floor( viewportHeight * 0.5 ) );
    return Math.max( 1, viewportHeight - overlap );
}

function buildScrollPositions( scrollHeight, viewportHeight ) {
    if ( scrollHeight <= viewportHeight ) return [ 0 ];

    const maxScrollY = Math.max( 0, scrollHeight - viewportHeight );
    const step = getScrollStep( viewportHeight );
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

async function saveRunningStatus( { tab, mode, frameIds }, progress ) {
    await saveCaptureStatus( { state: 'running', tabId: tab.id, url: tab.url, mode, frameIds, ...progress } );
}

function getCaptureFailureReason( error ) {
    if ( error instanceof CaptureError ) return error.reason;
    return isExpectedPermissionError( error ) ? 'not-allowed' : 'failed';
}

// Runs in the page. The messages keep the worker going, and start it again if the browser has stopped it,
// which is when it notices that the capture was lost. A page that can't reach the extension puts itself back.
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
        if ( response?.isCapturing !== false && chrome.runtime?.id ) return;
        clearInterval( watch );
        if ( window.__infinityGauntletCaptureWatch === watch ) globalThis.InfinityGauntletPageCapture?.restore();
    }, checkIntervalMs );
    window.__infinityGauntletCaptureWatch = watch;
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

        await captureFrames.restore( lost.tabId, lost.frameIds );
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

// An extension can have one hidden page, so stitching and reading the screen size share it.
async function ensureOffscreenDocument() {
    const offscreenUrl = chrome.runtime.getURL( OFFSCREEN_URL );

    if ( chrome.runtime.getContexts ) {
        const contexts = await chrome.runtime.getContexts( {
            contextTypes: [ 'OFFSCREEN_DOCUMENT' ],
            documentUrls: [ offscreenUrl ]
        } );

        if ( contexts.length > 0 ) return;
    }

    try {
        await chrome.offscreen.createDocument( {
            url: OFFSCREEN_URL,
            reasons: [ 'BLOBS', 'MATCH_MEDIA' ],
            justification: 'Stitch scrolling screenshot tiles into one PNG image, and read the screen size to keep the mini player on it.'
        } );
    } catch ( error ) {
        if ( !error?.message?.includes( 'Only a single offscreen document' ) ) throw error;
    }
}

async function readMainScreen() {
    await ensureOffscreenDocument();
    return chrome.runtime.sendMessage( { type: 'readMainScreen' } );
}

async function stitchScreenshotTiles( payload ) {
    await ensureOffscreenDocument();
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

    return chrome.tabs.create( createProperties );
}

async function storeScreenshotForReview( { dataUrl, title, pageUrl, note } ) {
    const record = await screenshotStore.createScreenshotLibraryItem( {
        dataUrl,
        title,
        hostname: new URL( pageUrl ).hostname,
        note,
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

// The page shows what it is asked to, unless it has gone or changed too much to go on.
async function askCapturedPage( { capture, watcher }, ask ) {
    throwIfCancelled( capture );
    try {
        const answer = await ask();
        if ( answer !== null ) return answer;
    } catch ( error ) {
        await watcher.assertActive();
        throw new CaptureError( PAGE_CHANGED_MESSAGE, 'page-changed', { cause: error } );
    }
    throw new CaptureError( PAGE_CHANGED_MESSAGE, 'page-changed' );
}

const getBoxHeight = box => Math.max( 0, box.bottom - box.top );

function roundToPixels( { left, top, right, bottom }, scale ) {
    const round = value => Math.round( value * scale ) / scale;
    return { left: round( left ), top: round( top ), right: round( right ), bottom: round( bottom ) };
}

// An area that isn't the whole window keeps what is above and below it, so the picture is taller than its content.
function buildScreenshotMetrics( { title, backgroundColor, devicePixelRatio }, area, { contentHeight, endBottom } ) {
    const box = roundToPixels( area.box, devicePixelRatio );
    const { width, height } = area.viewport;
    return {
        title: title || 'page',
        backgroundColor,
        devicePixelRatio,
        scrollWidth: width,
        scrollHeight: Math.ceil( area.isWindow ? contentHeight : box.top + contentHeight + height - ( endBottom ?? box.bottom ) ),
        captureScrollHeight: contentHeight,
        scrollContainerTop: box.top,
        scrollContainerBottom: box.bottom,
        scrollContainerLeft: box.left,
        scrollContainerRight: box.right,
        viewportWidth: width,
        viewportHeight: height,
        usesElementScroll: !area.isWindow
    };
}

function getHeightLimit( { box, viewport, scrollHeight } ) {
    const largest = Math.min( MAX_SCREENSHOT_DIMENSION, Math.floor( MAX_SCREENSHOT_AREA / viewport.width ) );
    return Math.min( Math.max( scrollHeight, MAX_GROWN_HEIGHT_PX ), largest - ( viewport.height - getBoxHeight( box ) ) );
}

async function readCapturedPlace( session ) {
    const place = await askCapturedPage( session, () => captureFrames.readPlace( session.view ) );
    const { width, height } = session.view.area.viewport;
    if ( place.viewport.width === width && place.viewport.height === height ) return place;
    throw new CaptureError( PAGE_CHANGED_MESSAGE, 'page-changed' );
}

// A list that has loaded more before is likely to do so again, so it gets longer.
async function waitForMoreContent( session, place, hasGrown ) {
    const waitMs = hasGrown ? GROWING_LIST_WAIT_MS : MORE_CONTENT_WAIT_MS;
    let latest = place;
    for ( let waited = 0; latest.isAtEnd && waited < waitMs; waited += MORE_CONTENT_CHECK_MS ) {
        await wait( MORE_CONTENT_CHECK_MS );
        latest = await readCapturedPlace( session );
    }
    return latest;
}

async function showPiece( session, y ) {
    const { view, tiles } = session;
    const startedAt = Date.now();
    await askCapturedPage( session, async () => {
        await captureFrames.showPart( view, { y, isFirst: tiles.length === 0 } );
        return true;
    } );
    await wait( Math.max( 0, SCREENSHOT_CAPTURE_DELAY_MS - ( Date.now() - startedAt ) ) );

    const place = await readCapturedPlace( session );
    if ( !view.hasScroller || !place.isAtEnd || place.y + getBoxHeight( place.box ) >= session.heightLimit - 1 ) return place;
    return waitForMoreContent( session, place, place.scrollHeight > view.area.scrollHeight + 1 );
}

function getEndReason( { tiles, heightLimit, isRevealed }, place ) {
    if ( place.isAtEnd ) return isRevealed || place.hiddenBottom <= MAX_HIDDEN_PX ? 'complete' : null;
    if ( place.y + getBoxHeight( place.box ) >= heightLimit - 1 ) return 'cut-short';
    const previous = tiles.at( -1 );
    return previous && place.y <= previous.y + 0.5 ? 'stopped-scrolling' : null;
}

async function showEndParts( session ) {
    const height = await askCapturedPage( session, () => captureFrames.showEnd( session.view ) );
    if ( height > 0 ) await wait( END_PARTS_DELAY_MS );
    return height;
}

async function reportPiece( { capture, tiles }, place, y ) {
    const position = tiles.length + 1;
    const left = buildScrollPositions( place.scrollHeight - y, getBoxHeight( place.box ) ).length;
    await reportCaptureProgress( capture, { phase: 'capturing', position, total: tiles.length + left } );
}

// The first piece shows the page as it stands. The rest needs the whole area, which the window can cut off.
async function revealArea( session ) {
    await askCapturedPage( session, () => captureFrames.reveal( session.view ) );
    session.isRevealed = true;
}

async function capturePieces( session ) {
    const { capture, watcher, view, tiles, heightLimit } = session;
    const scale = view.devicePixelRatio;
    let place = view.area;
    let y = 0;
    let endReason = null;

    while ( !endReason ) {
        await reportPiece( session, place, y );
        place = await showPiece( session, y );
        endReason = getEndReason( session, place );
        const endPartsHeight = endReason ? await showEndParts( session ) : 0;
        throwIfCancelled( capture );
        tiles.push( {
            dataUrl: await captureTabTile( capture.tab, watcher ),
            x: 0,
            y: Math.round( place.y * scale ) / scale,
            area: roundToPixels( place.box, scale ),
            endPartsHeight
        } );
        if ( tiles.length === 1 && !endReason ) await revealArea( session );
        const height = getBoxHeight( place.box );
        y = Math.min( place.y + getScrollStep( height ), place.scrollHeight - height, heightLimit - height );
    }
    return endReason === 'complete' ? null : endReason;
}

async function watchOtherFrames( { capture, view } ) {
    const frameIds = [ view.frameId, ...view.holders.map( ( { frameId } ) => frameId ) ].filter( frameId => frameId !== 0 );
    await Promise.all( frameIds.map( frameId => executeInTab( capture.tab.id, watchCaptureFromPage, [], frameId ) ) );
}

// Null when the area can't be brought fully into view, so its start couldn't be captured.
async function prepareCapturedPage( session ) {
    const { view } = session;
    await watchOtherFrames( session );
    await captureFrames.prepare( view );
    if ( view.area.hiddenTop > MAX_HIDDEN_PX ) await captureFrames.reveal( view );
    const place = await captureFrames.readPlace( view );
    return place && place.hiddenTop <= MAX_HIDDEN_PX && getBoxHeight( place.box ) >= 1 ? place : null;
}

async function captureScrollingArea( session ) {
    const { view, tiles } = session;
    view.area = view.area && await prepareCapturedPage( session );
    if ( !view.area ) return null;

    validateScreenshotDimensions( buildScreenshotMetrics( view, view.area, { contentHeight: view.area.scrollHeight } ) );
    session.heightLimit = getHeightLimit( view.area );
    const endReason = await capturePieces( session );

    const last = tiles.at( -1 );
    const firstArea = { ...view.area, box: tiles[ 0 ].area };
    const metrics = buildScreenshotMetrics( view, firstArea, { contentHeight: last.y + getBoxHeight( last.area ), endBottom: last.area.bottom } );
    const hasBarBelow = metrics.usesElementScroll && await captureFrames.hasBarBelow( view, last.area );
    return { metrics: { ...metrics, hasBarBelow }, note: endReason ?? ( view.isPlaceUnknown ? 'visible-only' : null ) };
}

async function captureFullPage( capture ) {
    const { tab } = capture;
    const watcher = watchCaptureTab( tab );
    const tiles = [];
    let captured = null;

    try {
        const view = await captureFrames.open( tab.id );
        capture.frameIds = view.frameIds;
        view.title ||= tab.title;
        await reportCaptureProgress( capture, { phase: 'starting' } );
        captured = await captureScrollingArea( { capture, watcher, view, tiles } );
    } finally {
        watcher.stop();
        await captureFrames.restore( tab.id, capture.frameIds );
    }

    if ( !captured ) return captureVisibleArea( capture, 'visible-only' );

    await reportCaptureProgress( capture, { phase: 'saving' } );
    const { metrics, note } = captured;
    const dataUrl = await stitchScreenshotTiles( { metrics, tiles } );
    return saveCapture( capture, { dataUrl, title: metrics.title, tileCount: tiles.length, note } );
}

async function captureVisibleArea( capture, note ) {
    const { tab } = capture;
    const captureTabWatcher = watchCaptureTab( tab );
    let dataUrl;
    try {
        dataUrl = await captureTabTile( tab, captureTabWatcher );
    } finally {
        captureTabWatcher.stop();
    }
    return saveCapture( capture, { dataUrl, title: tab.title || 'page', tileCount: 1, note } );
}

async function saveCapture( capture, { dataUrl, title, tileCount, note } ) {
    throwIfCancelled( capture );
    let screenshotId;
    try {
        screenshotId = await storeScreenshotForReview( { dataUrl, title, pageUrl: capture.tab.url, note } );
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
            error: [ 'Failed to save screenshot to the library.', screenshotStore.CAPTURE_NOTES[ note ] ].filter( Boolean ).join( ' ' ),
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

    const capture = { mode, tab: null, frameIds: [ 0 ], isCancelled: false };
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
    handleMessage( message, sender )
        .then( sendResponse )
        .catch( error => {
            if ( !isExpectedPermissionError( error ) ) {
                console.error( 'Service Worker: Message handler error:', error );
            }
            sendResponse( { success: false, error: error.message } );
        } );
    return true;
} );

async function handleMessage( message, sender ) {
    await bypassesReady;
    const { type, url, key, minutes, tabId, mode, fallbackDownloadId, frame } = message;

    switch ( type ) {
        case 'getBlockedUrls':
            return { success: true, urls: await getBlockedUrls() };

        case 'getBlockingStatus':
            return getBlockingStatus( url );

        case 'addUrl':
            return addBlockedUrl( url, { replaceGroupSites: message.replaceGroupSites === true } );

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
            await goBack( tabId ?? sender?.tab?.id );
            return { success: true };

        case 'recordActivity':
            return recordActivity( message, sender );

        case 'getEarnedBalances':
            return { success: true, ...getEarnedBalances( await readEarnedTime() ) };

        case 'borrowEarnedTime':
            return borrowEarnedTime( url, minutes );

        case 'confirmSpend':
            return confirmSpending( sender?.tab?.id );

        case 'captureScreenshot':
            return captureScreenshot( mode );

        case 'cancelCapture':
            return cancelCapture();

        case 'checkCapture':
            await lostCaptureEnded;
            return { success: true, isCapturing: activeCapture !== null };

        case 'placeMiniPlayer':
            await miniPlayerLayout.placeMiniPlayer( readMainScreen );
            return { success: true };

        case 'resetMiniPlayer':
            await miniPlayerLayout.resetMiniPlayer( frame, readMainScreen );
            return { success: true };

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
    const [ blockedUrls, earned ] = await Promise.all( [ getBlockedUrls(), readEarnedTime() ] );
    const isBlocked = findEntriesInForce( address, blockedUrls, earned ).length > 0 || isOutOfEarnedTime( address, earned );
    return isBlocked && await isToolOn( BLOCKING_TOOL );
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
async function handleNavigation( { frameId, tabId, url, transitionType } ) {
    if ( frameId !== 0 ) return;

    try {
        await bypassesReady;
        await followSpendSession( tabId, url, transitionType );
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
        tabsLeftFront.delete( tabId );
        setSpendTab( tabId, false ).catch( error => console.error( 'Service Worker: Error forgetting a closed tab:', error ) );
    } );
}
chrome.tabs?.onActivated?.addListener( noteFrontTabChange );
chrome.windows?.onFocusChanged?.addListener( noteFrontTabChange );

chrome.alarms.onAlarm.addListener( async ( { name } ) => {
    if ( name !== BYPASS_ALARM ) return;
    await bypassesReady;
    await cleanupExpiredBypassesAndBlockTabs();
} );

chrome.storage.onChanged.addListener( async ( changes, areaName ) => {
    if ( areaName !== 'sync' ) return;
    const change = changes[ toolState.getToolKey( BLOCKING_TOOL ) ];
    await bypassesReady;
    if ( change ) await handleBlockingSwitch( change.newValue !== false );
    // A new Spend site with nothing earned closes at once, like a new block.
    else if ( changes[ earnedTime.GROUPS_KEY ] ) await blockMatchingTabs( await getBlockedUrls() );
} );

chrome.windows.onBoundsChanged.addListener( miniPlayerLayout.handleBoundsChanged );

chrome.commands.onCommand.addListener( async command => {
    if ( command === CAPTURE_COMMAND ) await captureFromShortcut();
} );

// Starts the worker with the browser, so `initialize` runs before anything else needs it.
chrome.runtime.onStartup.addListener( () => { } );

// Older versions let a schedule start when it ends, which is dark all day. It becomes the Default Dark once.
async function convertDarkModeSchedule() {
    try {
        const settings = await chrome.storage.sync.get( darkMode.AUTOMATIC_DARK_MODE_KEYS );
        const changes = darkMode.getScheduleConversion( settings );
        if ( changes ) await chrome.storage.sync.set( changes );
    } catch ( error ) {
        console.error( 'Service Worker: Error converting an all-day dark mode schedule:', error );
    }
}

async function initialize() {
    await bypassesReady;
    await resumeBypasses();
    await getBlockedUrls();
    await convertDarkModeSchedule();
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
        findMatchingEntries,
        isExpectedPermissionError,
        handleMessage,
        handleNavigation,
        handleNavigationStart,
        initialize,
        convertDarkModeSchedule,
        endLostCapture,
        watchCaptureFromPage,
        addBypass,
        cleanupExpiredBypassesAndBlockTabs,
        blockMatchingTabs,
        stopBypassExpirationChecker,
        stopBadgeUpdate,
        buildScrollPositions,
        captureScreenshot,
        downloadCapturedScreenshotFallback,
        renderCaptureNotice,
        removeCaptureNotice,
        getBlockedUrlsCache: () => [ ...blockedUrlsCache ],
        resetBlockedUrlsCache: () => { blockedUrlsCache = []; },
        STORAGE_KEY
    };
}
