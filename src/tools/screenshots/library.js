import '../../screenshot-store.js';
import '../../utils/time-format.js';
import { createButton, createMenuButton } from '../../ui/controls.js';
import { createElement, createIcon, createStone } from '../../ui/elements.js';
import { createField, createProblemLine, createRefresher, replaceRows } from '../../ui/page-parts.js';
import { getEditorAddress } from './addresses.js';
import { exportEdited, exportOriginal } from './export.js';
import { SORT_OPTIONS, findScreenshots, getSiteName } from './finding.js';
import { createPictures } from './pictures.js';
import { formatSize } from './usage.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const { formatCaptureDate } = globalThis.InfinityGauntletTimeFormat;
const LOADING_CARD_COUNT = 8;

function describeCount( count ) {
    return count === 1 ? '1 screenshot' : `${count} screenshots`;
}

function describeItems( items ) {
    const bytes = items.reduce( ( total, item ) => total + ( item.totalBytes || 0 ), 0 );
    return `${describeCount( items.length )}, ${formatSize( bytes )} on this computer`;
}

function createMessage( { stone, title, text, action } ) {
    return createElement( 'div', {
        className: 'box empty',
        children: [
            ...( stone ? [ stone ] : [] ),
            createElement( 'h2', { children: [ title ] } ),
            createElement( 'p', { className: 'muted', children: [ text ] } ),
            ...( action ? [ createButton( action ) ] : [] )
        ]
    } );
}

function createLoadingCards() {
    return createElement( 'ul', {
        className: 'shots',
        attributes: { 'aria-busy': 'true', 'aria-label': 'Loading screenshots' },
        children: Array.from( { length: LOADING_CARD_COUNT }, () => createElement( 'li', {
            className: 'shot',
            children: [
                createElement( 'span', { className: 'skeleton pic' } ),
                createElement( 'span', { className: 'skeleton' } )
            ]
        } ) )
    } );
}

function createFinder( onChange ) {
    const search = createField( { id: 'library-search', label: 'Search titles and sites', type: 'search' } );
    search.element.className = 'search';
    search.input.addEventListener( 'input', onChange );
    const sort = createElement( 'select', {
        className: 'field',
        attributes: { id: 'library-sort' },
        children: SORT_OPTIONS.map( ( { value, label } ) => createElement( 'option', { attributes: { value }, children: [ label ] } ) )
    } );
    sort.addEventListener( 'change', onChange );
    const summary = createElement( 'p', { className: 'small muted' } );
    const element = createElement( 'div', {
        className: 'finder',
        children: [
            search.element,
            createElement( 'div', {
                className: 'sort',
                children: [
                    createElement( 'label', { className: 'lbl', attributes: { for: 'library-sort' }, children: [ 'Sort by' ] } ),
                    sort
                ]
            } ),
            summary
        ]
    } );
    return {
        element,
        summary,
        getQuery: () => ( { search: search.input.value, sort: sort.value } ),
        clear() {
            search.input.value = '';
            search.input.focus();
            onChange();
        }
    };
}

function createCard( item, { createPicture, actions } ) {
    const { id, title, createdAt } = item;
    const href = getEditorAddress( id );
    const details = [ getSiteName( item ), formatCaptureDate( createdAt ) ].filter( Boolean ).join( ', ' );
    const menuLabel = `Actions for ${title}`;
    const card = createElement( 'li', {
        className: 'shot',
        children: [
            // The title is the same link, so screen readers and the Tab key skip this one.
            createElement( 'a', { attributes: { href, tabindex: '-1', 'aria-hidden': 'true' }, children: [ createPicture( item ) ] } ),
            createElement( 'div', {
                className: 'meta',
                children: [
                    createElement( 'div', {
                        className: 'grow',
                        children: [
                            createElement( 'a', { className: 'cut', attributes: { href, title }, children: [ title ] } ),
                            createElement( 'p', { className: 'small muted cut', children: [ details ] } )
                        ]
                    } ),
                    createMenuButton( {
                        trigger: createButton( { ariaLabel: menuLabel, variant: 'quiet icon-only', children: [ createIcon( 'dots' ) ] } ),
                        label: menuLabel,
                        items: [
                            { label: 'Export', onSelect: () => actions.exportEdited( id ) },
                            { label: 'Export original', hint: 'Without your edits', onSelect: () => actions.exportOriginal( id ) },
                            { label: 'Delete', isDanger: true, onSelect: () => actions.remove( item ) }
                        ]
                    } )
                ]
            } )
        ]
    } );
    card.dataset.key = id;
    return card;
}

function createActions( { problem, announce, onRemoved } ) {
    // Read again, because the screenshot may have been edited in another tab since the list was drawn.
    async function getItem( id ) {
        const item = await screenshotStore.getScreenshotLibraryItem( id );
        if ( !item ) throw new Error( 'It isn\u2019t in the library any more.' );
        return item;
    }

    async function run( action, failureText ) {
        if ( !await problem.guard( action, failureText ) ) problem.element.scrollIntoView?.( { block: 'nearest' } );
    }

    return {
        exportEdited: id => run( async () => {
            const item = await getItem( id );
            await exportEdited( item );
            announce( `${item.title} exported.` );
        }, 'Couldn\u2019t export it.' ),
        exportOriginal: id => run( async () => {
            const item = await getItem( id );
            if ( await exportOriginal( item ) ) announce( `Original of ${item.title} exported.` );
        }, 'Couldn\u2019t export it.' ),
        remove: ( { id, title } ) => run( async () => {
            if ( !window.confirm( `Delete \u201c${title}\u201d? This can\u2019t be undone.` ) ) return;
            await screenshotStore.deleteScreenshotLibraryItem( id );
            announce( `${title} deleted.` );
            await onRemoved();
        }, 'Couldn\u2019t delete it.' )
    };
}

export async function mountLibrary( container, { signal, announce, tool } ) {
    const problem = createProblemLine();
    const list = createElement( 'ul', { className: 'shots', attributes: { 'aria-label': 'Screenshots' } } );
    const content = createElement( 'div', { children: [ createLoadingCards() ] } );
    const createPicture = createPictures( signal );
    const cards = new Map();
    let items = [];

    const finder = createFinder( () => {
        render();
        announce( `${describeCount( findScreenshots( items, finder.getQuery() ).length )} shown.` );
    } );
    const actions = createActions( { problem, announce, onRemoved: () => refresh() } );
    finder.element.hidden = true;
    container.append( createElement( 'div', { className: 'library', children: [ finder.element, problem.element, content ] } ) );

    function getCard( item ) {
        const version = JSON.stringify( [ item.title, item.updatedAt ] );
        if ( cards.get( item.id )?.version !== version ) {
            cards.set( item.id, { version, element: createCard( item, { createPicture, actions } ) } );
        }
        return cards.get( item.id ).element;
    }

    function showCards( found ) {
        const elements = found.map( getCard );
        const isSame = elements.length === list.children.length &&
            elements.every( ( element, index ) => element === list.children[ index ] );
        if ( !isSame ) replaceRows( list, elements );
        if ( list.parentElement !== content ) content.replaceChildren( list );
    }

    function render() {
        const query = finder.getQuery();
        const found = findScreenshots( items, query );
        finder.element.hidden = items.length === 0;
        finder.summary.textContent = describeItems( items );
        if ( found.length > 0 ) {
            showCards( found );
        } else if ( items.length > 0 ) {
            content.replaceChildren( createMessage( {
                title: `Nothing matches \u201c${query.search.trim()}\u201d`,
                text: 'Search looks at titles and site names.',
                action: { label: 'Clear search', onClick: finder.clear }
            } ) );
        } else {
            content.replaceChildren( createMessage( {
                stone: createStone( tool ),
                title: 'No screenshots yet',
                text: 'Open the page you want to keep, click the Infinity Gauntlet icon in Chrome\u2019s toolbar, then choose Capture.'
            } ) );
        }
    }

    function showLoadFailure( error ) {
        console.error( 'Main page: Error opening the screenshot library:', error );
        finder.element.hidden = true;
        content.replaceChildren( createMessage( {
            title: 'The library didn\u2019t open',
            text: 'Your screenshots are still on this computer. Try again, or restart Chrome if this keeps happening.',
            action: { label: 'Try again', onClick: refresh }
        } ) );
    }

    const refresh = createRefresher( async () => {
        try {
            items = await screenshotStore.listScreenshotLibraryItems();
            if ( !signal.aborted ) render();
        } catch ( error ) {
            if ( !signal.aborted ) showLoadFailure( error );
        }
    } );

    // The library doesn't announce its changes, so look again when someone comes back to this tab.
    document.addEventListener( 'visibilitychange', () => {
        if ( document.visibilityState === 'visible' ) refresh();
    }, { signal } );
    window.addEventListener( 'pageshow', event => { if ( event.persisted ) refresh(); }, { signal } );
    await refresh();
}
