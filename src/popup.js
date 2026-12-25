import { TOOLS } from './tools/registry.js';
import { createElement, createIcon } from './ui/elements.js';
import { createRowView, createToolRow } from './ui/tool-row.js';
import { getPageContext, getSiteInitial } from './utils/page-context.js';

const rows = new Map();
let currentPage = null;
let stopCurrentPage = () => { };

function announce( message ) {
    document.getElementById( 'announcement' ).textContent = message;
}

function describePage( context ) {
    if ( context.kind === 'browser' ) {
        return {
            mark: createIcon( 'browser' ),
            name: 'Browser page',
            detail: 'Chrome doesn\u2019t let extensions change it.'
        };
    }
    if ( context.kind === 'file' ) return { mark: createIcon( 'file' ), name: 'Local file', detail: context.title };
    return { mark: getSiteInitial( context.hostname ), name: context.site, detail: context.title };
}

function renderHeader( context ) {
    const { mark, name, detail } = describePage( context );
    document.getElementById( 'page-header' ).replaceChildren(
        createElement( 'span', { className: 'site-mark', attributes: { 'aria-hidden': 'true' }, children: [ mark ] } ),
        createElement( 'div', {
            className: 'grow',
            children: [
                createElement( 'h1', { className: 'cut', attributes: { title: name }, children: [ name ] } ),
                createElement( 'p', { className: 'small muted cut', attributes: { title: detail }, children: [ detail ] } )
            ]
        } )
    );
}

function getRow( tool ) {
    if ( !rows.has( tool.id ) ) rows.set( tool.id, createToolRow( tool ) );
    return rows.get( tool.id );
}

// Rows already on screen are kept, so their old content stays until the new content is ready.
function renderRows( context, signal ) {
    const container = document.getElementById( 'tool-rows' );
    const tools = TOOLS.filter( tool => tool.isAvailable( context ) );
    const elements = tools.map( tool => getRow( tool ).element );
    const isSameSet = elements.length === container.children.length &&
        elements.every( element => element.parentElement === container );
    if ( !isSameSet ) container.replaceChildren( ...elements );

    for ( const tool of tools ) {
        createRowView( tool, getRow( tool ), { signal, refresh: showCurrentPage, announce } ).mount( context );
    }
}

export async function showCurrentPage() {
    stopCurrentPage();
    const controller = new AbortController();
    stopCurrentPage = () => controller.abort();

    let context = { kind: 'browser' };
    try {
        const [ tab ] = await chrome.tabs.query( { active: true, currentWindow: true } );
        context = await getPageContext( tab );
    } catch ( error ) {
        console.error( 'Popup: Error reading the current tab:', error );
    }
    if ( controller.signal.aborted ) return;

    currentPage = context;
    renderHeader( context );
    renderRows( context, controller.signal );
}

export function handleTabUpdated( tabId, changes ) {
    if ( !currentPage || tabId !== currentPage.tabId ) return;
    if ( changes.url ) {
        showCurrentPage();
    } else if ( changes.title && currentPage.kind !== 'blocked' ) {
        currentPage = { ...currentPage, title: changes.title };
        renderHeader( currentPage );
    }
}

document.getElementById( 'all-tools-link' ).append( createIcon( 'open' ) );
chrome.tabs.onUpdated.addListener( handleTabUpdated );
showCurrentPage();
