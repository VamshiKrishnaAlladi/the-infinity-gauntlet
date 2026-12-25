import '../../utils/site-rules.js';
import { createButton, createOpenLink, createSplitButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { formatClock, startCountdown } from '../../utils/countdown.js';
import { requestFromWorker } from '../worker-request.js';

const siteRules = globalThis.InfinityGauntletSiteRules;
const BLOCKED_STATUS = {
    site: 'Whole site blocked',
    section: 'This section is blocked',
    page: 'Only this page blocked'
};

function countOf( count, noun ) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function describeBlockList( entries ) {
    const pageCount = entries.filter( entry => siteRules.getEntryScope( entry ) === 'page' ).length;
    const siteCount = entries.length - pageCount;
    const parts = [];
    if ( siteCount > 0 ) parts.push( countOf( siteCount, 'site' ) );
    if ( pageCount > 0 ) parts.push( countOf( pageCount, 'page' ) );
    return parts.length > 0 ? `${parts.join( ', ' )} blocked` : 'Nothing blocked yet';
}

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
            () => requestFromWorker( { type: 'blockFromTab', url: entry, tabUrl: context.url } ),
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

async function mountPopupRow( view, context ) {
    if ( context.kind === 'browser' || context.kind === 'file' ) return showBlockList( view );

    const { matches, bypass, undo } = await requestFromWorker( { type: 'getBlockingStatus', url: context.url } );
    if ( undo ) return showUndo( view, context, undo );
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
    page: 'src/settings.html#blocking',
    isAvailable: () => true,
    mountPopupRow
};
