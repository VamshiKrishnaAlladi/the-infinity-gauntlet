import '../screenshot-store.js';
import '../utils/time-format.js';
import { createClock, createEndButton, getAllowances, getAllowedSite } from '../tools/blocking/allowances.js';
import { getToolList, setToolOn } from '../tools/tool-list.js';
import { createElement, createStone } from '../ui/elements.js';
import {
    createEmptyRow, createProblemLine, createRefresher, createRow, createSection, createSiteMark, createSwitch,
    createTextBlock, replaceRows
} from '../ui/page-parts.js';
import { getSiteInitial } from '../utils/page-context.js';
import { watchStorage } from '../utils/settings-store.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const { formatCaptureDate } = globalThis.InfinityGauntletTimeFormat;
const RECENT_COUNT = 3;

function createAllowedSection( { signal, announce } ) {
    const problem = createProblemLine();
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Allowed right now' } } );
    let countdowns = new AbortController();
    signal.addEventListener( 'abort', () => countdowns.abort(), { once: true } );

    function createAllowanceRow( allowance, onEnded ) {
        const site = getAllowedSite( allowance );
        const clock = createClock( allowance, { signal: countdowns.signal, onEnded } );
        return createRow( allowance.hostname, [
            createSiteMark( getSiteInitial( site ), { isLarge: true } ),
            createTextBlock( site, [ 'Blocked again in ', clock ] ),
            createEndButton( site, [ allowance ], { problem, announce, onEnded } )
        ] );
    }

    async function load( tools, refresh ) {
        const isBlockingOn = tools.find( ( { tool } ) => tool.id === 'blocking' ).isOn;
        const allowances = await getAllowances();
        if ( signal.aborted ) return;
        countdowns.abort();
        countdowns = new AbortController();
        const empty = isBlockingOn ? 'Nothing. Every block is in place.' : 'Blocking is off, so every site is open.';
        const rows = allowances.map( allowance => createAllowanceRow( allowance, refresh ) );
        replaceRows( list, rows.length > 0 ? rows : [ createEmptyRow( empty ) ] );
    }

    const element = createSection( { title: 'Allowed right now', children: [ list, problem.element ] } );
    return { element, load };
}

function createToolsSection() {
    const problem = createProblemLine();
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Tools' } } );
    const rows = new Map();

    function getToolRow( tool ) {
        if ( rows.has( tool.id ) ) return rows.get( tool.id );
        const stone = createStone( tool );
        const link = createElement( 'a', { attributes: { href: `#/${tool.id}` }, children: [ tool.name ] } );
        const text = createTextBlock( link, ' ' );
        const control = createSwitch( {
            label: tool.name,
            checked: true,
            onChange: isOn => problem.guard( () => setToolOn( tool, isOn ), `Couldn\u2019t switch ${tool.name}.` )
        } );
        const row = { element: createRow( tool.id, [ stone, text, control ] ), stone, control, status: text.querySelector( 'p' ) };
        rows.set( tool.id, row );
        return row;
    }

    async function describe( { tool, isOn } ) {
        if ( !isOn ) return 'Off';
        try {
            return await tool.describeStatus();
        } catch ( error ) {
            console.error( `Main page: Error reading the status of ${tool.name}:`, error );
            return 'Couldn\u2019t load the status';
        }
    }

    async function load( tools ) {
        const statuses = await Promise.all( tools.map( describe ) );
        const elements = tools.map( ( { tool, isOn }, index ) => {
            const row = getToolRow( tool );
            row.stone.classList.toggle( 'is-off', !isOn );
            row.control.checked = isOn;
            row.status.textContent = statuses[ index ];
            return row.element;
        } );
        const isSameOrder = elements.length === list.children.length &&
            elements.every( ( element, index ) => element === list.children[ index ] );
        if ( !isSameOrder ) replaceRows( list, elements );
    }

    const element = createSection( { title: 'Tools', children: [ list, problem.element ] } );
    return { element, load };
}

function createRecentSection( signal ) {
    const list = createElement( 'ul', { className: 'shots' } );
    const empty = createElement( 'p', { className: 'box note', children: [
        'No screenshots yet. Open the page you want to keep, then choose Capture in the popup.'
    ] } );
    let shownKey = null;
    let imageUrls = [];

    function releaseImages() {
        for ( const url of imageUrls ) URL.revokeObjectURL( url );
        imageUrls = [];
    }
    signal.addEventListener( 'abort', releaseImages, { once: true } );

    function createShot( { id, title, createdAt, thumbnailBlob, originalBlob } ) {
        const href = chrome.runtime.getURL( `src/screenshot-review.html?id=${encodeURIComponent( id )}` );
        const imageUrl = URL.createObjectURL( thumbnailBlob || originalBlob );
        imageUrls.push( imageUrl );
        return createElement( 'li', {
            children: [ createElement( 'a', {
                className: 'shot',
                attributes: { href, target: '_blank' },
                children: [
                    createElement( 'img', { attributes: { src: imageUrl, alt: '' } } ),
                    createElement( 'b', { className: 'cut', attributes: { title }, children: [ title ] } ),
                    createElement( 'span', { className: 'small muted', children: [ formatCaptureDate( createdAt ) ] } )
                ]
            } ) ]
        } );
    }

    async function load() {
        const items = ( await screenshotStore.listScreenshotLibraryItems() )
            .sort( ( a, b ) => ( b.createdAt || 0 ) - ( a.createdAt || 0 ) )
            .slice( 0, RECENT_COUNT );
        if ( signal.aborted ) return;

        const key = JSON.stringify( items.map( item => [ item.id, item.title, item.updatedAt, item.thumbnailBytes ] ) );
        if ( key === shownKey ) return;
        shownKey = key;
        releaseImages();
        list.replaceChildren( ...items.map( createShot ) );
        list.hidden = items.length === 0;
        empty.hidden = items.length > 0;
    }

    const openLibrary = createElement( 'a', {
        attributes: { href: chrome.runtime.getURL( 'src/screenshot-library.html' ), target: '_blank' },
        children: [ 'Open library' ]
    } );
    const element = createSection( { title: 'Recent screenshots', action: openLibrary, children: [ list, empty ] } );
    return { element, load };
}

export async function mountPage( container, { signal, announce } ) {
    const allowed = createAllowedSection( { signal, announce } );
    const tools = createToolsSection();
    const recent = createRecentSection( signal );
    const problem = createProblemLine();

    async function load() {
        const toolList = await getToolList();
        const results = await Promise.allSettled( [ allowed.load( toolList, refresh ), tools.load( toolList ), recent.load() ] );
        const failure = results.find( result => result.status === 'rejected' );
        if ( failure ) throw failure.reason;
        problem.clear();
    }

    const refresh = createRefresher( () => load().catch( error => {
        console.error( 'Main page: Error loading the overview:', error );
        problem.show( 'Couldn\u2019t load everything here. Reload this page to try again.' );
    } ) );

    watchStorage( {
        areas: [ 'sync', 'local', 'session' ],
        isRelevant: key => key !== 'lastPage',
        onChange: refresh,
        signal
    } );
    // The library doesn't announce its changes, so look again when someone comes back to this tab.
    document.addEventListener( 'visibilitychange', () => {
        if ( document.visibilityState === 'visible' ) refresh();
    }, { signal } );

    await refresh();
    container.append( problem.element, allowed.element, tools.element, recent.element );
}

