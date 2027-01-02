import * as general from './pages/general.js';
import * as overview from './pages/overview.js';
import { TOOLS } from './tools/registry.js';
import { getToolList, isToolListKey } from './tools/tool-list.js';
import { createToolSwitch } from './tools/tool-switch.js';
import { createButton } from './ui/controls.js';
import { createElement, createIcon, createStone } from './ui/elements.js';
import { createProblemLine, createRefresher } from './ui/page-parts.js';
import { watchStorage } from './utils/settings-store.js';

const LAST_PAGE_KEY = 'lastPage';
const SIDEBAR_COLLAPSED_KEY = 'isSidebarCollapsed';
const PEEK_OPEN_MS = 150;
const PEEK_CLOSE_MS = 250;
const APP_NAME = 'The Infinity Gauntlet';
const HOME = 'overview';
const PLAIN_PAGES = [
    { id: 'overview', name: 'Overview', icon: 'home', mountPage: overview.mountPage },
    { id: 'general', name: 'General', icon: 'sliders', mountPage: general.mountPage }
];
const PAGES = new Map( [ ...PLAIN_PAGES, ...TOOLS ].map( page => [ page.id, page ] ) );
const menuLinks = new Map();
let tools = TOOLS.map( tool => ( { tool, isOn: true } ) );
let currentPage = null;
let currentTab;
let pageBody = null;
let header = null;
let closePage = () => { };
let isSidebarCollapsed = false;
let peekTimer;

function announce( message ) {
    document.getElementById( 'announcement' ).textContent = message;
}

// ---------- menu ----------

function getMenuLink( page ) {
    if ( !menuLinks.has( page.id ) ) {
        menuLinks.set( page.id, createElement( 'a', {
            attributes: { href: `#/${page.id}` },
            children: [ page.icon ? createIcon( page.icon ) : createStone( page ), createSideText( page.name ) ]
        } ) );
    }
    return menuLinks.get( page.id );
}

function createSideText( text ) {
    return createElement( 'span', { className: 'side-text', children: [ text ] } );
}

function createMenuCaption( text ) {
    return createElement( 'span', { className: 'cap', children: [ text ] } );
}

function renderMenuState() {
    for ( const { tool, isOn } of tools ) {
        const link = getMenuLink( tool );
        link.querySelector( '.stone' ).classList.toggle( 'is-off', !isOn );
        link.querySelector( '.off' )?.remove();
        if ( !isOn ) link.append( createElement( 'span', { className: 'off', children: [ 'Off' ] } ) );
    }
    for ( const [ id, link ] of menuLinks ) {
        if ( id === currentPage ) link.setAttribute( 'aria-current', 'page' );
        else link.removeAttribute( 'aria-current' );
        if ( isSidebarCollapsed ) link.title = PAGES.get( id ).name;
        else link.removeAttribute( 'title' );
    }
}

function renderMenu() {
    const menu = document.getElementById( 'menu' );
    const focused = menu.contains( document.activeElement ) ? document.activeElement : null;
    menu.replaceChildren(
        getMenuLink( PAGES.get( 'overview' ) ),
        createMenuCaption( 'Tools' ),
        ...tools.map( ( { tool } ) => getMenuLink( tool ) ),
        createMenuCaption( 'Extension' ),
        getMenuLink( PAGES.get( 'general' ) )
    );
    focused?.focus();
    renderMenuState();
}

// In a narrow window the menu is one scrolling line.
function revealCurrentLink() {
    const menu = document.getElementById( 'menu' );
    const link = menuLinks.get( currentPage );
    menu.scrollLeft = link.offsetLeft - menu.offsetLeft - ( menu.clientWidth - link.offsetWidth ) / 2;
}

// ---------- sidebar ----------

function renderSidebar() {
    const toggle = document.getElementById( 'sidebar-toggle' );
    const label = isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
    const app = document.querySelector( '.app' );
    app.classList.toggle( 'is-collapsed', isSidebarCollapsed );
    clearTimeout( peekTimer );
    app.classList.remove( 'is-peeking' );
    toggle.replaceChildren( createIcon( isSidebarCollapsed ? 'expand' : 'collapse' ), createSideText( label ) );
    if ( isSidebarCollapsed ) toggle.title = label;
    else toggle.removeAttribute( 'title' );
    renderMenuState();
}

// A collapsed sidebar opens over the page while the pointer is on it. The delays keep a pointer that only
// passes over it, or slips off for a moment, from making it flicker.
function watchSidebarPeek() {
    const app = document.querySelector( '.app' );
    const side = document.querySelector( '.side' );
    const peekAfter = ( isPeeking, delay ) => {
        clearTimeout( peekTimer );
        peekTimer = setTimeout( () => app.classList.toggle( 'is-peeking', isPeeking && isSidebarCollapsed ), delay );
    };
    side.addEventListener( 'mouseenter', () => {
        if ( isSidebarCollapsed ) peekAfter( true, PEEK_OPEN_MS );
    } );
    side.addEventListener( 'mouseleave', () => peekAfter( false, PEEK_CLOSE_MS ) );
}

async function readSidebarState() {
    try {
        return ( await chrome.storage.local.get( [ SIDEBAR_COLLAPSED_KEY ] ) )[ SIDEBAR_COLLAPSED_KEY ] === true;
    } catch ( error ) {
        console.error( 'Main page: Error reading whether the sidebar is collapsed:', error );
        return false;
    }
}

async function toggleSidebar() {
    isSidebarCollapsed = !isSidebarCollapsed;
    renderSidebar();
    try {
        await chrome.storage.local.set( { [ SIDEBAR_COLLAPSED_KEY ]: isSidebarCollapsed } );
    } catch ( error ) {
        console.error( 'Main page: Error saving whether the sidebar is collapsed:', error );
    }
}

// ---------- pages ----------

function createHeading( page ) {
    return createElement( 'h1', { attributes: { tabindex: '-1' }, children: [ page.name ] } );
}

function createToolHeader( tool ) {
    const problem = createProblemLine();
    const stone = createStone( tool );
    const label = createElement( 'span' );
    const controller = new AbortController();
    const description = createElement( 'p', { className: 'muted', children: [ tool.description ] } );
    const toolSwitch = createToolSwitch( tool, {
        problem, announce, signal: controller.signal, onPending: isPending => { description.hidden = isPending; }
    } );
    header = {
        close: () => controller.abort(),
        show() {
            const { isOn } = tools.find( entry => entry.tool === tool );
            stone.classList.toggle( 'is-off', !isOn );
            label.textContent = isOn ? 'On' : 'Off';
            toolSwitch.show( isOn );
        }
    };
    header.show();

    return createElement( 'header', {
        children: [
            createElement( 'div', {
                className: 'phead',
                children: [
                    stone,
                    createElement( 'div', {
                        className: 'grow',
                        children: [ createHeading( tool ), description, toolSwitch.pending ]
                    } ),
                    createElement( 'label', { className: 'on', children: [ label, toolSwitch.input ] } )
                ]
            } ),
            problem.element
        ]
    } );
}

function getTab( page, tabId ) {
    return page.tabs?.find( tab => tab.id === tabId ) || page.tabs?.[ 0 ];
}

// The first tab has the tool's own address, so links to the tool don't need to know about tabs.
function getAddress( page, tab ) {
    return !tab || tab === page.tabs[ 0 ] ? `#/${page.id}` : `#/${page.id}/${tab.id}`;
}

function createTabs( page ) {
    return createElement( 'nav', {
        className: 'tabs',
        attributes: { 'aria-label': page.name },
        children: page.tabs.map( tab => createElement( 'a', {
            attributes: { href: getAddress( page, tab ) },
            children: [ tab.name ]
        } ) )
    } );
}

function renderTabState() {
    for ( const link of document.querySelectorAll( '.tabs a' ) ) {
        if ( link.getAttribute( 'href' ) === getAddress( PAGES.get( currentPage ), currentTab ) ) link.setAttribute( 'aria-current', 'page' );
        else link.removeAttribute( 'aria-current' );
    }
}

async function mountPage( page, body, signal ) {
    try {
        await ( currentTab || page ).mountPage( body, { signal, announce, tool: page } );
    } catch ( error ) {
        console.error( `Main page: ${page.name} failed to load:`, error );
        if ( signal.aborted ) return;
        const problem = createProblemLine();
        problem.show( `Couldn\u2019t load this page. ${error.message}` );
        body.replaceChildren(
            problem.element,
            createElement( 'div', { children: [ createButton( { label: 'Try again', onClick: () => openPage( page.id, currentTab?.id ) } ) ] } )
        );
    }
}

function showPage( page ) {
    const isFirstPage = currentPage === null;
    currentPage = page.id;
    header?.close();
    header = null;
    pageBody = createElement( 'div' );
    document.getElementById( 'page' ).replaceChildren( createElement( 'div', {
        className: 'col',
        children: [
            page.icon ? createHeading( page ) : createToolHeader( page ),
            ...( page.tabs ? [ createTabs( page ) ] : [] ),
            pageBody
        ]
    } ) );
    document.title = `${page.name} - ${APP_NAME}`;
    renderMenuState();
    revealCurrentLink();
    if ( !isFirstPage ) window.scrollTo( 0, 0 );
    chrome.storage.local.set( { [ LAST_PAGE_KEY ]: page.id } )
        .catch( error => console.error( 'Main page: Error saving the last page:', error ) );
    return isFirstPage;
}

async function openPage( id, tabId ) {
    const page = PAGES.get( id );
    const isNewPage = id !== currentPage;
    closePage();
    const controller = new AbortController();
    closePage = () => controller.abort();

    const isFirstPage = isNewPage && showPage( page );
    currentTab = getTab( page, tabId );
    renderTabState();
    const body = createElement( 'div', { className: 'col' } );
    pageBody.replaceWith( body );
    pageBody = body;
    const isFocusLost = document.activeElement === document.body;
    if ( !isFirstPage && ( isNewPage || isFocusLost ) ) {
        document.querySelector( '#page h1' ).focus( { preventScroll: true } );
    }
    await mountPage( page, body, controller.signal );
}

// ---------- which page to open ----------

function getLinkedPage() {
    return location.hash.replace( /^#\/?/, '' ).split( '/' );
}

async function getLastPage() {
    try {
        return ( await chrome.storage.local.get( [ LAST_PAGE_KEY ] ) )[ LAST_PAGE_KEY ];
    } catch ( error ) {
        console.error( 'Main page: Error reading the last page:', error );
        return HOME;
    }
}

async function followAddress() {
    const [ linkedId, tabId ] = getLinkedPage();
    const wanted = linkedId || await getLastPage();
    const page = PAGES.get( PAGES.has( wanted ) ? wanted : HOME );
    const tab = getTab( page, tabId );
    const address = getAddress( page, tab );
    if ( location.hash !== address ) history.replaceState( null, '', address );
    if ( page.id !== currentPage || tab !== currentTab ) await openPage( page.id, tab?.id );
}

const refreshTools = createRefresher( async () => {
    try {
        const previousOrder = tools.map( ( { tool } ) => tool.id ).join();
        tools = await getToolList();
        if ( tools.map( ( { tool } ) => tool.id ).join() === previousOrder ) renderMenuState();
        else renderMenu();
        header?.show();
    } catch ( error ) {
        console.error( 'Main page: Error reading which tools are on:', error );
    }
} );

async function start() {
    isSidebarCollapsed = await readSidebarState();
    renderMenu();
    renderSidebar();
    document.getElementById( 'sidebar-toggle' ).addEventListener( 'click', toggleSidebar );
    watchSidebarPeek();
    await refreshTools();
    window.addEventListener( 'hashchange', followAddress );
    watchStorage( { isRelevant: isToolListKey, onChange: refreshTools, signal: new AbortController().signal } );
    await followAddress();
}

export const ready = start();
