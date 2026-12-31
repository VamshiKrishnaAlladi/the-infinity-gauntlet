import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createButton, createOpenLink, createSplitButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { createNetTime } from '../../ui/page-parts.js';
import { formatClock, startCountdown } from '../../utils/countdown.js';
import { requestFromWorker } from '../worker-request.js';
import { describeBlockList, describeStatus } from './entries.js';
import { mountPage } from './page.js';
import { WEAKENING_SECONDS } from './weakening.js';

const siteRules = globalThis.InfinityGauntletSiteRules;
const earnedTime = globalThis.InfinityGauntletEarnedTime;
const { LABELS } = earnedTime;
const BLOCKED_STATUS = {
    site: 'Whole site blocked',
    section: 'This section is blocked',
    page: 'Only this page blocked'
};

export function describeBlock( matchingEntries ) {
    const scopes = matchingEntries.map( siteRules.getEntryScope );
    const widestScope = [ 'site', 'section', 'page' ].find( scope => scopes.includes( scope ) );
    return BLOCKED_STATUS[ widestScope ];
}

async function showBlockList( view ) {
    const { urls } = await requestFromWorker( { type: 'getBlockedUrls' } );
    view.render( { status: describeBlockList( urls ), control: createOpenLink( blocking ), progress: null } );
}

function showBlockButton( view, context ) {
    async function block( entry ) {
        const isBlocked = await view.run(
            () => requestFromWorker( { type: 'blockFromTab', url: entry } ),
            'Couldn\u2019t block it'
        );
        if ( !isBlocked ) return;
        view.announce( `${context.site} blocked. You can undo this for 10 seconds.` );
        view.refresh();
    }

    const blockSite = () => block( siteRules.toSiteEntry( context.url ) );
    const pageAddress = siteRules.toPageUrl( context.url ).replace( /^https?:\/\/(www\.)?/, '' );
    view.render( {
        status: 'Not blocked',
        control: createSplitButton( {
            label: 'Block site',
            onClick: blockSite,
            menuLabel: 'More ways to block',
            items: [
                { label: 'Whole site', hint: `${context.site} and its subdomains`, onSelect: blockSite },
                {
                    label: 'Only this page',
                    hint: pageAddress,
                    onSelect: () => block( siteRules.toPageEntry( context.url ) )
                }
            ]
        } ),
        progress: null
    } );
}

function showUndo( view, context, { entry, expiresAt } ) {
    const seconds = createElement( 'span', { className: 'num' } );
    const undo = () => view.run( async () => {
        await requestFromWorker( { type: 'undoBlock', url: entry } );
        view.announce( `${context.site} is no longer blocked.` );
        view.refresh();
    }, 'Couldn\u2019t undo it' );

    view.render( {
        status: 'Blocked just now',
        control: createButton( {
            ariaLabel: `Undo blocking ${context.site}`,
            onClick: undo,
            children: [ 'Undo', seconds ]
        } ),
        progress: null
    } );
    startCountdown( {
        expiresAt,
        signal: view.signal,
        onSecond: remaining => { seconds.textContent = remaining; },
        onEnd: view.refresh
    } );
}

function showAllowance( view, context, { expiresAt, durationMs } ) {
    const endAccess = () => view.run( async () => {
        await requestFromWorker( { type: 'endBypass', url: context.url } );
        view.announce( `${context.site} is blocked again.` );
        view.refresh();
    }, 'Couldn\u2019t end it' );
    const totalSeconds = Math.ceil( durationMs / 1000 );

    view.render( { control: createButton( { label: 'End now', onClick: endAccess } ) } );
    startCountdown( {
        expiresAt,
        signal: view.signal,
        onSecond: remaining => view.render( {
            status: [
                'Allowed for ',
                createElement( 'b', { className: 'num', children: [ formatClock( remaining ) ] } ),
                ' more'
            ],
            progress: { label: 'Time left', value: remaining, max: totalSeconds }
        } ),
        onEnd: endAccess
    } );
}

function describeShares( groups ) {
    return groups.map( group => `${group.name} ${earnedTime.formatNetBalance( earnedTime.getNetMs( group ) )}` ).join( ', ' );
}

// One figure, the balance less what is owed, so a loan reads as time below zero.
function describeEarnedTime( earned ) {
    const netMs = earned.netMs ?? earned.balanceMs;
    const name = earnedTime.isOwing( netMs ) ? LABELS.owed : LABELS.balance.toLowerCase();
    if ( earned.role === 'earn' ) {
        return [ `${LABELS.earnSite} for ${earned.groups[ 0 ].name} \u00b7 `, createNetTime( netMs ), ` ${name}` ];
    }
    const shares = earned.groups.length > 1 ? [ ` (${describeShares( earned.groups )})` ] : [];
    if ( Math.round( netMs / 1000 ) === Math.round( earned.balanceMs / 1000 ) ) {
        return [ createNetTime( netMs ), ` of ${LABELS.earnedTime} left`, ...shares ];
    }
    const left = createElement( 'b', { className: 'num', children: [ earnedTime.formatBalance( earned.balanceMs ) ] } );
    return [ createNetTime( netMs ), ` ${name} \u00b7 `, left, ' left to spend', ...shares ];
}

async function mountPopupRow( view, context ) {
    if ( context.kind === 'browser' || context.kind === 'file' ) return showBlockList( view );

    const { matches, bypass, undo, earnedTime: earned } = await requestFromWorker( { type: 'getBlockingStatus', url: context.url } );
    if ( undo ) return showUndo( view, context, undo );
    if ( earned ) return view.render( { status: describeEarnedTime( earned ), control: createOpenLink( blocking ), progress: null } );
    if ( matches.length > 0 && bypass ) return showAllowance( view, context, bypass );
    if ( matches.length === 0 && context.kind === 'site' ) return showBlockButton( view, context );

    view.render( {
        status: matches.length > 0 ? describeBlock( matches ) : 'Not blocked',
        control: createOpenLink( blocking ),
        progress: null
    } );
}

export const blocking = {
    id: 'blocking',
    name: 'Blocking',
    stone: 'orchid',
    shapes: '<path class="faint" d="M12 2.500l8 3v5.700c0 5-3.300 8.500-8 10.300-4.700-1.800-8-5.300-8-10.300V5.500z"/><path stroke-width="3" d="M8.700 12h6.600"/>',
    page: 'src/main.html#/blocking',
    description: 'Keep yourself off sites you don\u2019t want to visit.',
    turnOffSeconds: WEAKENING_SECONDS,
    contentScripts: [ {
        matches: [ '<all_urls>' ],
        js: [ 'src/utils/tool-state.js', 'src/utils/site-rules.js', 'src/utils/earned-time.js', 'src/earned-time-tracker.js' ]
    } ],
    isAvailable: () => true,
    mountPopupRow,
    describeStatus,
    mountPage
};
