import { TOOLS } from './tools/registry.js';
import { getToolList } from './tools/tool-list.js';
import { createElement, createIcon } from './ui/elements.js';
import { createRowView, createToolRow } from './ui/tool-row.js';
import { getPageContext, getSiteInitial } from './utils/page-context.js';

const ROW_LIMIT = 6;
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
function placeRows( container, tools ) {
    const elements = tools.map( tool => getRow( tool ).element );
    const isSameList = elements.length === container.children.length &&
        elements.every( ( element, index ) => element === container.children[ index ] );
    if ( !isSameList ) container.replaceChildren( ...elements );
}

function renderMoreButton( count ) {
    const button = document.getElementById( 'more-tools' );
    button.hidden = count === 0;
    button.replaceChildren(
        createElement( 'span', { className: 'grow', children: [ `More tools (${count})` ] } ),
        createIcon( 'down' )
    );
}

function toggleMoreTools() {
    const button = document.getElementById( 'more-tools' );
    const isOpen = button.getAttribute( 'aria-expanded' ) !== 'true';
    button.setAttribute( 'aria-expanded', String( isOpen ) );
    document.getElementById( 'more-tool-rows' ).hidden = !isOpen;
}

function renderRows( context, toolsInUse, signal ) {
    const container = document.getElementById( 'tool-rows' );
    const tools = toolsInUse.filter( tool => tool.isAvailable( context ) );
    placeRows( container, tools.slice( 0, ROW_LIMIT ) );
    placeRows( document.getElementById( 'more-tool-rows' ), tools.slice( ROW_LIMIT ) );
    renderMoreButton( Math.max( 0, tools.length - ROW_LIMIT ) );
    if ( tools.length === 0 ) {
        const text = 'No tool is on for this page. Turn one on in All tools and settings.';
        container.replaceChildren( createElement( 'p', { className: 'no-tools muted', children: [ text ] } ) );
    }

    for ( const tool of tools ) {
        createRowView( tool, getRow( tool ), { signal, refresh: showCurrentPage, announce } ).mount( context );
    }
}

// If the choices can't be read, showing every tool is better than showing none.
async function getToolsInUse() {
    try {
        return ( await getToolList() ).filter( ( { isOn } ) => isOn ).map( ( { tool } ) => tool );
    } catch ( error ) {
        console.error( 'Popup: Error reading which tools are on:', error );
        return TOOLS;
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
    const toolsInUse = await getToolsInUse();
    if ( controller.signal.aborted ) return;

    currentPage = context;
    renderHeader( context );
    renderRows( context, toolsInUse, controller.signal );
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

document.getElementById( 'more-tools' ).addEventListener( 'click', toggleMoreTools );
document.getElementById( 'all-tools-link' ).append( createIcon( 'open' ) );
chrome.tabs.onUpdated.addListener( handleTabUpdated );
showCurrentPage();
