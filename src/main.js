import * as general from './pages/general.js';
import * as overview from './pages/overview.js';
import { TOOLS } from './tools/registry.js';
import { getToolList, isToolListKey, setToolOn } from './tools/tool-list.js';
import { createButton } from './ui/controls.js';
import { createElement, createIcon, createStone } from './ui/elements.js';
import { createProblemLine, createRefresher, createSwitch } from './ui/page-parts.js';
import { watchStorage } from './utils/settings-store.js';

const LAST_PAGE_KEY = 'lastPage';
const HOME = 'overview';
const PLAIN_PAGES = [
    { id: 'overview', name: 'Overview', icon: 'home', mountPage: overview.mountPage },
    { id: 'general', name: 'General', icon: 'sliders', mountPage: general.mountPage }
];
const PAGES = new Map( [ ...PLAIN_PAGES, ...TOOLS ].map( page => [ page.id, page ] ) );
const menuLinks = new Map();
let tools = TOOLS.map( tool => ( { tool, isOn: true } ) );
let currentPage = null;
let headerSwitch = null;
let closePage = () => { };

function announce( message ) {
    document.getElementById( 'announcement' ).textContent = message;
}

// ---------- menu ----------

function getMenuLink( page ) {
    if ( !menuLinks.has( page.id ) ) {
        menuLinks.set( page.id, createElement( 'a', {
            attributes: { href: `#/${page.id}` },
            children: [ page.icon ? createIcon( page.icon ) : createStone( page ), page.name ]
        } ) );
    }
    return menuLinks.get( page.id );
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

// ---------- pages ----------

function createHeading( page ) {
    return createElement( 'h1', { attributes: { tabindex: '-1' }, children: [ page.name ] } );
}

function createToolHeader( tool ) {
    const problem = createProblemLine();
    const stone = createStone( tool );
    const label = createElement( 'span' );
    const input = createSwitch( {
        label: tool.name,
        checked: true,
        onChange: isOn => problem.guard( () => setToolOn( tool, isOn ), `Couldn\u2019t switch ${tool.name}.` )
    } );
    headerSwitch = {
        show() {
            const { isOn } = tools.find( entry => entry.tool === tool );
            stone.classList.toggle( 'is-off', !isOn );
            label.textContent = isOn ? 'On' : 'Off';
            input.checked = isOn;
        }
    };
    headerSwitch.show();

    return createElement( 'header', {
        children: [
            createElement( 'div', {
                className: 'phead',
                children: [
                    stone,
                    createElement( 'div', {
                        className: 'grow',
                        children: [
                            createHeading( tool ),
                            createElement( 'p', { className: 'muted', children: [ tool.description ] } )
                        ]
                    } ),
                    createElement( 'label', { className: 'on', children: [ label, input ] } )
                ]
            } ),
            problem.element
        ]
    } );
}

async function mountPage( page, body, signal ) {
    try {
        await page.mountPage( body, { signal, announce } );
    } catch ( error ) {
        console.error( `Main page: ${page.name} failed to load:`, error );
        if ( signal.aborted ) return;
        const problem = createProblemLine();
        problem.show( `Couldn\u2019t load this page. ${error.message}` );
        body.replaceChildren(
            problem.element,
            createElement( 'div', { children: [ createButton( { label: 'Try again', onClick: () => openPage( page.id ) } ) ] } )
        );
    }
}

async function openPage( id ) {
    const page = PAGES.get( id );
    const isFirstPage = currentPage === null;
    closePage();
    const controller = new AbortController();
    closePage = () => controller.abort();
    currentPage = id;
    headerSwitch = null;

    const body = createElement( 'div', { className: 'col' } );
    const header = page.icon ? createHeading( page ) : createToolHeader( page );
    document.getElementById( 'page' ).replaceChildren( createElement( 'div', { className: 'col', children: [ header, body ] } ) );
    document.title = `${page.name} - Infinity Gauntlet`;
    renderMenuState();
    revealCurrentLink();
    if ( !isFirstPage ) {
        window.scrollTo( 0, 0 );
        header.parentElement.querySelector( 'h1' ).focus( { preventScroll: true } );
    }

    chrome.storage.local.set( { [ LAST_PAGE_KEY ]: id } )
        .catch( error => console.error( 'Main page: Error saving the last page:', error ) );
    await mountPage( page, body, controller.signal );
}

// ---------- which page to open ----------

function getLinkedPage() {
    return location.hash.replace( /^#\/?/, '' );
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
    const wanted = getLinkedPage() || await getLastPage();
    const id = PAGES.has( wanted ) ? wanted : HOME;
    if ( location.hash !== `#/${id}` ) history.replaceState( null, '', `#/${id}` );
    if ( id !== currentPage ) await openPage( id );
}

const refreshTools = createRefresher( async () => {
    try {
        const previousOrder = tools.map( ( { tool } ) => tool.id ).join();
        tools = await getToolList();
        if ( tools.map( ( { tool } ) => tool.id ).join() === previousOrder ) renderMenuState();
        else renderMenu();
        headerSwitch?.show();
    } catch ( error ) {
        console.error( 'Main page: Error reading which tools are on:', error );
    }
} );

async function start() {
    renderMenu();
    await refreshTools();
    window.addEventListener( 'hashchange', followAddress );
    watchStorage( { isRelevant: isToolListKey, onChange: refreshTools, signal: new AbortController().signal } );
    await followAddress();
}

export const ready = start();
