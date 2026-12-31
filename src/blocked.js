import './utils/block-waits.js';
import './utils/site-rules.js';
import './utils/earned-time.js';
import { requestFromWorker } from './tools/worker-request.js';
import { createButton } from './ui/controls.js';
import { createElement } from './ui/elements.js';
import { createProblemLine, createRefresher } from './ui/page-parts.js';
import { createProgressBar, setProgress } from './ui/progress-bar.js';
import { formatClock, startCountdown } from './utils/countdown.js';
import { isWebAddress, openInPlace } from './utils/open-in-place.js';
import { readSettings, watchStorage } from './utils/settings-store.js';
import { startVisibleWait } from './utils/visible-wait.js';

const siteRules = globalThis.InfinityGauntletSiteRules;
const { WAIT_LENGTH_KEY, ACCESS_MINUTES, getWaitLength, getWaitSeconds } = globalThis.InfinityGauntletBlockWaits;
const earnedTime = globalThis.InfinityGauntletEarnedTime;
const { LABELS } = earnedTime;
const UNUSED_WAIT_LIMIT_MS = 5 * 60 * 1000;
const EARN_LINKS_PER_GROUP = 3;
const RELEVANT_KEYS = [
    'blockedUrls', 'allowedUntil', 'toolEnabled:blocking', WAIT_LENGTH_KEY, earnedTime.GROUPS_KEY, earnedTime.BALANCES_KEY
];

const params = new URLSearchParams( location.search );
const address = params.get( 'url' ) || '';
const endedSeconds = Number( params.get( 'ended' ) );
const problem = createProblemLine();
let stepName = null;
let step = new AbortController();
let isOpening = false;

function announce( message ) {
    document.getElementById( 'announcement' ).textContent = message;
}

// ---------- what is blocked ----------

function getWidestEntry( entries ) {
    for ( const scope of [ 'site', 'section', 'page' ] ) {
        const entry = entries.find( candidate => siteRules.getEntryScope( candidate.trim() ) === scope );
        if ( entry ) return { entry: entry.trim(), scope };
    }
    return null;
}

function getSubject( { scope }, site ) {
    if ( scope === 'page' || site === address ) return 'This page';
    return scope === 'site' ? site : `This part of ${site}`;
}

function getReason( { entry, scope }, site ) {
    const entryHostname = siteRules.getEntryHostname( entry );
    if ( !entryHostname && scope === 'site' ) return `You blocked every site with \u201c${entry}\u201d in its name.`;
    if ( !entryHostname ) return `You blocked every address with \u201c${entry}\u201d in it.`;
    if ( scope === 'page' ) return 'You blocked only this page.';
    if ( scope === 'section' ) return 'You blocked this section of the site.';
    const blockedSite = siteRules.toSiteEntry( `http://${entryHostname}` );
    return site === blockedSite ? 'You blocked the whole site.' : `You blocked everything on ${blockedSite}.`;
}

// `subject` is what opens together, so a page block never claims to open the whole site.
function describeBlock( entries ) {
    const site = siteRules.toSiteEntry( address );
    const widest = getWidestEntry( entries );
    return { subject: getSubject( widest, site ), reason: getReason( widest, site ) };
}

function lowerFirst( subject ) {
    return subject.replace( /^This /, 'this ' );
}

// ---------- drawing ----------

function showHeading( heading, detail ) {
    document.getElementById( 'heading' ).textContent = heading;
    document.getElementById( 'detail' ).replaceChildren( ...detail );
    document.title = heading;
}

function showStep( name, children, { heading } = {} ) {
    const container = document.getElementById( 'step' );
    const hadFocus = container.contains( document.activeElement );
    step.abort();
    step = new AbortController();
    stepName = name;
    container.replaceChildren( ...children );
    if ( hadFocus ) heading?.focus();
}

function createStepHeading( text ) {
    return createElement( 'h2', { attributes: { tabindex: '-1' }, children: [ text ] } );
}

function createPanel( children ) {
    return createElement( 'section', { className: 'box panel', children } );
}

function createAddressLine() {
    const shown = address.replace( /^https?:\/\/(www\.)?/, '' ).replace( /\/$/, '' );
    return createElement( 'span', {
        className: 'address', attributes: { title: address }, children: [ `You were opening ${shown}.` ]
    } );
}

function showBlock( { subject, reason } ) {
    if ( endedSeconds > 0 ) {
        const minutes = endedSeconds / 60;
        const heading = Number.isInteger( minutes ) && minutes > 1 ? `Your ${minutes} minutes are up` : 'Your time is up';
        showHeading( heading, [ `${subject} is blocked again.` ] );
    } else {
        showHeading( `${subject} is blocked`, [ createAddressLine(), reason ] );
    }
}

// ---------- steps ----------

async function openAddress() {
    if ( isOpening ) return;
    isOpening = true;
    await openInPlace( address );
}

function showChoices( block, waitLength ) {
    const buttons = ACCESS_MINUTES.map( minutes => {
        const seconds = getWaitSeconds( waitLength, minutes );
        const button = createElement( 'button', {
            attributes: { type: 'button' },
            children: [
                createElement( 'b', { children: [ `${minutes} min` ] } ),
                createElement( 'span', { className: 'small muted', children: [ `${seconds} s wait` ] } )
            ]
        } );
        button.addEventListener( 'click', () => showWait( block, { minutes, seconds } ) );
        return button;
    } );
    const heading = createStepHeading( 'Need it for a while?' );
    showStep( 'choose', [ heading, createElement( 'div', { className: 'choices', children: buttons } ) ], { heading } );
}

function showWait( block, { minutes, seconds } ) {
    const heading = createStepHeading( `Allow for ${minutes} minutes` );
    const count = createElement( 'span', { className: 'count num' } );
    const bar = createProgressBar( { label: 'Wait', value: 0, max: seconds } );
    problem.clear();
    showStep( 'wait', [ createPanel( [
        heading,
        createElement( 'div', { children: [
            count, ' ', createElement( 'span', { className: 'muted', children: [ 'seconds until you can open it' ] } )
        ] } ),
        bar,
        createElement( 'p', { className: 'small muted', children: [ 'The wait pauses while you are on another tab.' ] } ),
        createButton( { label: 'Choose a different time', variant: 'quiet', onClick: chooseAgain } )
    ] ) ], { heading } );
    announce( `Wait ${seconds} seconds.` );

    startVisibleWait( {
        seconds,
        signal: step.signal,
        onSecond( remaining ) {
            count.textContent = remaining;
            setProgress( bar, seconds - remaining );
            if ( remaining === seconds / 2 ) announce( `${remaining} seconds left.` );
        },
        onEnd: () => showReady( block, minutes )
    } );
}

function showReady( block, minutes ) {
    const name = lowerFirst( block.subject );
    const heading = createStepHeading( 'Still want to open it?' );
    const open = createButton( {
        label: `Open ${name} for ${minutes} minutes`,
        async onClick() {
            open.disabled = true;
            isOpening = true;
            const isAllowed = await problem.guard(
                () => requestFromWorker( { type: 'addBypass', url: address, minutes } ), 'Couldn\u2019t open it.'
            );
            isOpening = false;
            open.disabled = false;
            if ( isAllowed ) openAddress();
        }
    } );
    showStep( 'ready', [ createPanel( [
        heading,
        createElement( 'p', { className: 'muted', children: [
            `${block.subject} will be allowed for ${minutes} minutes. You can end it early from the toolbar popup.`
        ] } ),
        open
    ] ) ], { heading } );
    announce( 'The wait is over. You can open it now.' );

    // A wait finished long ago says nothing about wanting the page now.
    const timer = setTimeout( chooseAgain, UNUSED_WAIT_LIMIT_MS );
    step.signal.addEventListener( 'abort', () => clearTimeout( timer ), { once: true } );
}

// The wait was already done for this page, usually in another tab.
function showAllowed( { subject }, { expiresAt } ) {
    showHeading( `${subject} is allowed for now`, [ createAddressLine() ] );
    const clock = createElement( 'b', { className: 'num' } );
    const heading = createStepHeading( 'You can open it' );
    showStep( 'allowed', [ createPanel( [
        heading,
        createElement( 'p', { className: 'muted', children: [ 'Blocked again in ', clock ] } ),
        createButton( { label: `Open ${lowerFirst( subject )}`, onClick: openAddress } )
    ] ) ], { heading } );
    startCountdown( {
        expiresAt,
        signal: step.signal,
        onSecond: remaining => { clock.textContent = formatClock( remaining ); },
        onEnd: refresh
    } );
}

// ---------- earned time ----------

function getEarnSiteAddress( entry ) {
    const address = entry.replace( /^page:/i, '' );
    return siteRules.hasScheme( address ) ? address : `https://${address}`;
}

function createEarnLinks( group ) {
    if ( group.earnSites.length === 0 ) {
        return [ createElement( 'p', { className: 'small muted', children: [
            `${group.name} has no ${LABELS.earnSites} yet. Add some in Blocking settings.`
        ] } ) ];
    }
    return group.earnSites.slice( 0, EARN_LINKS_PER_GROUP ).map( entry => createElement( 'a', {
        className: 'btn',
        attributes: { href: getEarnSiteAddress( entry ) },
        children: [ `Go to ${entry.replace( /^page:/i, '' ).replace( /^https?:\/\/(www\.)?/i, '' )}` ]
    } ) );
}

function createDebt( group ) {
    if ( !( group.debtMs > 0 ) ) return [];
    return [ ' \u00b7 Owes ', createElement( 'b', { className: 'num', children: [ earnedTime.formatBalance( group.debtMs ) ] } ) ];
}

function createGroupBalance( group ) {
    return createElement( 'div', {
        className: 'earn-group',
        children: [
            createElement( 'div', { className: 'earn-head', children: [
                createElement( 'h3', { children: [ group.name ] } ),
                createElement( 'span', { className: 'small muted', children: [
                    `${LABELS.balance} `, createElement( 'b', { className: 'num', children: [ earnedTime.formatBalance( group.balanceMs ) ] } ),
                    ...createDebt( group )
                ] } )
            ] } ),
            createElement( 'p', { className: 'small muted', children: [ `${group.rate}.` ] } ),
            createElement( 'div', { className: 'earn-links', children: createEarnLinks( group ) } )
        ]
    } );
}

async function borrow( minutes, button ) {
    button.disabled = true;
    isOpening = true;
    const isBorrowed = await problem.guard(
        () => requestFromWorker( { type: 'borrowEarnedTime', url: address, minutes } ), 'Couldn\u2019t borrow time.'
    );
    isOpening = false;
    button.disabled = false;
    if ( isBorrowed ) openAddress();
}

function createBorrowing( earned ) {
    const lender = earned.groups.find( group => group.id === earned.lenderId );
    if ( !lender ) {
        const owing = earned.groups.filter( group => group.debtMs > 0 ).map( group => group.name ).join( ', ' );
        return [ createElement( 'p', { className: 'small muted', children: [
            `${owing} still owes time. A loan is paid back from the next ${LABELS.earnedTime}, and then you can borrow again.`
        ] } ) ];
    }
    const buttons = earnedTime.BORROW_MINUTES.map( minutes => {
        const button = createButton( { label: `Borrow ${minutes} min`, onClick: () => borrow( minutes, button ) } );
        return button;
    } );
    return [
        createElement( 'p', { className: 'small muted', children: [
            `Borrow from ${lender.name}. It is paid back first from ${lender.name}\u2019s next ${LABELS.earnedTime}, and doesn\u2019t expire.`
        ] } ),
        createElement( 'div', { className: 'earn-links', children: buttons } )
    ];
}

function showOutOfEarnedTime( earned ) {
    const site = siteRules.toSiteEntry( address );
    const names = earned.groups.map( group => group.name ).join( ', ' );
    const where = earned.groups.length > 1 ? `every group it is in (${names})` : names;
    showHeading( `No ${LABELS.earnedTime} left`, [
        createAddressLine(), `${site} is a ${LABELS.spendSite}, and ${where} is at 0:00.`
    ] );
    const heading = createStepHeading( 'Earn more time' );
    showStep( 'earned', [ createPanel( [
        heading,
        createElement( 'p', { className: 'muted', children: [
            `Time on ${LABELS.earnSites} adds to the ${LABELS.balance.toLowerCase()}.`
        ] } ),
        ...earned.groups.map( createGroupBalance ),
        ...createBorrowing( earned )
    ] ) ], { heading } );
}

async function continueToSpend( button ) {
    button.disabled = true;
    isOpening = true;
    const isConfirmed = await problem.guard( () => requestFromWorker( { type: 'confirmSpend' } ), 'Couldn\u2019t open it.' );
    isOpening = false;
    button.disabled = false;
    if ( isConfirmed ) openAddress();
}

function createShares( groups ) {
    if ( groups.length < 2 ) return [];
    return [ createElement( 'ul', { className: 'shares small muted', children: groups.map( group => createElement( 'li', { children: [
        createElement( 'span', { children: [ group.name ] } ),
        createElement( 'b', { className: 'num', children: [ earnedTime.formatBalance( group.balanceMs ) ] } )
    ] } ) ) } ) ];
}

// Nothing is spent until Continue, and moving on to other Spend pages in this tab doesn't ask again.
function showSpendQuestion( earned ) {
    const site = siteRules.toSiteEntry( address );
    showHeading( `${site} uses ${LABELS.earnedTime}`, [
        createAddressLine(), `Time here counts against your ${LABELS.balance.toLowerCase()}.`
    ] );
    const heading = createStepHeading( 'Time left' );
    const proceed = createButton( { label: 'Continue', onClick: () => continueToSpend( proceed ) } );
    showStep( 'spend', [ createPanel( [
        heading,
        createElement( 'p', { className: 'time-left num', children: [ earnedTime.formatBalance( earned.balanceMs ) ] } ),
        ...createShares( earned.groups ),
        proceed
    ] ) ], { heading } );
}

// ---------- keeping up with the block ----------

async function load() {
    const [ status, settings ] = await Promise.all( [
        requestFromWorker( { type: 'getBlockingStatus', url: address } ), readSettings( { [ WAIT_LENGTH_KEY ]: undefined } )
    ] );
    if ( isOpening ) return;
    const isOutOfEarnedTime = Boolean( status.earnedTime?.isOut );
    const hasEarnedTime = status.earnedTime?.role === 'spend' && !isOutOfEarnedTime;
    if ( status.isOn && hasEarnedTime && ( !status.earnedTime.isConfirmed || stepName === 'earned' || stepName === 'spend' ) ) {
        showSpendQuestion( status.earnedTime );
        return;
    }
    if ( !status.isOn || hasEarnedTime || ( status.matches.length === 0 && !isOutOfEarnedTime ) ) {
        // Any website can lead here, and none may open a file that way.
        if ( isWebAddress( address ) || stepName ) await openAddress();
        else showHeading( 'This page is not blocked', [ createAddressLine() ] );
        return;
    }

    problem.clear();
    // Waiting can't open a Spend site, so the wait isn't offered while its balance is empty.
    if ( isOutOfEarnedTime ) {
        showOutOfEarnedTime( status.earnedTime );
        return;
    }
    if ( status.inForce.length === 0 ) {
        showAllowed( describeBlock( status.matches ), status.bypass );
        return;
    }
    const block = describeBlock( status.inForce );
    showBlock( block );
    // A change elsewhere must not restart a wait that is running or done.
    if ( stepName !== 'wait' && stepName !== 'ready' ) showChoices( block, getWaitLength( settings ) );
}

const refresh = createRefresher( async () => {
    try {
        await load();
    } catch ( error ) {
        isOpening = false;
        console.error( 'Blocked page: Error reading the block:', error );
        if ( !stepName ) showHeading( 'This page is blocked', [ createAddressLine() ] );
        problem.show( 'Couldn\u2019t check this block. Reload this page to try again.' );
    }
    document.getElementById( 'card' ).hidden = false;
} );

async function chooseAgain() {
    step.abort();
    stepName = 'choose';
    await refresh();
}

async function goBack() {
    await problem.guard( async () => {
        const { id } = await chrome.tabs.getCurrent();
        await requestFromWorker( { type: 'goBack', tabId: id } );
    }, 'Couldn\u2019t go back.' );
}

async function start() {
    document.getElementById( 'problem' ).replaceWith( problem.element );
    document.getElementById( 'go-back' ).addEventListener( 'click', goBack );
    if ( !isWebAddress( address ) && !address.startsWith( 'file:' ) ) {
        showHeading( 'This page is blocked', [ 'The address you were opening is missing.' ] );
        document.getElementById( 'card' ).hidden = false;
        return;
    }

    watchStorage( {
        areas: [ 'sync', 'local' ],
        isRelevant: key => RELEVANT_KEYS.includes( key ),
        onChange: refresh,
        signal: new AbortController().signal
    } );
    // Coming back to this page with Back or Forward shows it as it was left, even with the wait finished.
    window.addEventListener( 'pageshow', event => {
        if ( !event.persisted ) return;
        isOpening = false;
        chooseAgain();
    } );
    await refresh();
}

export const ready = start();
