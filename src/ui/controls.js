import { createElement, createIcon } from './elements.js';

const MENU_EDGE_GAP = 8;

export function createButton( { label, ariaLabel, onClick, variant = '', children = [ label ] } ) {
    const className = variant ? `btn ${variant}` : 'btn';
    const button = createElement( 'button', { className, attributes: { type: 'button' }, children } );
    if ( ariaLabel ) button.setAttribute( 'aria-label', ariaLabel );
    if ( onClick ) button.addEventListener( 'click', onClick );
    return button;
}

// A square button that shows only its icon, so it needs a name for screen readers.
export function createIconButton( { label, icon, onClick, isDanger = false } ) {
    const variant = isDanger ? 'quiet icon-only danger' : 'quiet icon-only';
    return createButton( { ariaLabel: label, variant, children: [ createIcon( icon ) ], onClick } );
}

// Plain text with a plus, for adding an item to the list under it.
export function createAddButton( { label, ariaLabel, onClick } ) {
    return createButton( { ariaLabel, variant: 'add-item', children: [ createIcon( 'plus' ), label ], onClick } );
}

export function createOpenLink( tool ) {
    return createElement( 'a', {
        className: 'btn',
        attributes: {
            href: chrome.runtime.getURL( tool.page ),
            target: '_blank',
            'aria-label': `Open ${tool.name}`
        },
        children: [ 'Open' ]
    } );
}

function getMenuItems( menu ) {
    return [ ...menu.querySelectorAll( 'button' ) ];
}

function keepWithinSides( menu ) {
    menu.style.translate = '';
    const { left, right } = menu.getBoundingClientRect();
    const leftOverflow = Math.max( 0, MENU_EDGE_GAP - left );
    const rightOverflow = Math.max( 0, right + MENU_EDGE_GAP - document.documentElement.clientWidth );
    if ( leftOverflow || rightOverflow ) menu.style.translate = `${leftOverflow || -rightOverflow}px`;
}

function openMenu( trigger, menu ) {
    menu.classList.remove( 'up' );
    menu.hidden = false;
    trigger.setAttribute( 'aria-expanded', 'true' );
    const isPastEdge = menu.getBoundingClientRect().bottom > document.body.getBoundingClientRect().bottom;
    menu.classList.toggle( 'up', isPastEdge );
    keepWithinSides( menu );
    const chosen = menu.querySelector( '[role="menuitemradio"][aria-checked="true"]' );
    ( chosen || getMenuItems( menu )[ 0 ] ).focus();
}

function closeMenu( trigger, menu ) {
    menu.hidden = true;
    trigger.setAttribute( 'aria-expanded', 'false' );
}

function moveMenuFocus( menu, key ) {
    const items = getMenuItems( menu );
    const current = items.indexOf( document.activeElement );
    const targets = {
        ArrowDown: ( current + 1 ) % items.length,
        ArrowUp: ( current - 1 + items.length ) % items.length,
        Home: 0,
        End: items.length - 1
    };
    if ( !( key in targets ) ) return false;
    items[ targets[ key ] ].focus();
    return true;
}

function attachMenu( container, trigger, menu ) {
    trigger.setAttribute( 'aria-haspopup', 'menu' );
    trigger.setAttribute( 'aria-expanded', 'false' );
    trigger.addEventListener( 'click', () => {
        if ( menu.hidden ) openMenu( trigger, menu );
        else closeMenu( trigger, menu );
    } );

    menu.addEventListener( 'keydown', event => {
        if ( event.key === 'Escape' ) {
            closeMenu( trigger, menu );
            trigger.focus();
        } else if ( !moveMenuFocus( menu, event.key ) ) {
            return;
        }
        // Escape would otherwise close the whole popup, and arrows would scroll it.
        event.preventDefault();
    } );

    container.addEventListener( 'focusout', event => {
        if ( !container.contains( event.relatedTarget ) ) closeMenu( trigger, menu );
    } );
}

// An item with isChosen set is one of several styles or modes, of which one is always on.
function createActionItem( { label, hint, icon, isDanger, isChosen, onSelect }, close ) {
    const isOption = isChosen !== undefined;
    const item = createElement( 'button', {
        className: [ isDanger && 'danger', icon && 'with-icon' ].filter( Boolean ).join( ' ' ),
        attributes: {
            type: 'button', role: isOption ? 'menuitemradio' : 'menuitem', tabindex: '-1',
            ...( isOption && { 'aria-checked': String( isChosen ) } )
        },
        children: icon ? [ createIcon( icon ), label ] : [ label ]
    } );
    if ( hint ) item.append( createElement( 'span', { className: 'hint', attributes: { title: hint }, children: [ hint ] } ) );
    item.addEventListener( 'click', () => {
        close();
        onSelect();
    } );
    return item;
}

function createCheckItem( { label, checked, onToggle } ) {
    const item = createElement( 'button', {
        attributes: { type: 'button', role: 'menuitemcheckbox', tabindex: '-1', 'aria-checked': String( checked ) },
        children: [ createIcon( 'check' ), label ]
    } );
    item.addEventListener( 'click', async () => {
        const next = item.getAttribute( 'aria-checked' ) !== 'true';
        if ( await onToggle( next ) ) item.setAttribute( 'aria-checked', String( next ) );
    } );
    return item;
}

// Items can be a function, for a menu that shows what is chosen at the moment it opens.
export function createMenuButton( { trigger, label, items, note, before = [], className = 'anchor' } ) {
    const list = createElement( 'div', { attributes: { role: 'menu', 'aria-label': label } } );
    const menu = createElement( 'div', { className: 'menu', children: note ? [ list, createElement( 'p', {
        className: 'small muted menu-note', children: [ note ]
    } ) ] : [ list ] } );
    menu.hidden = true;
    const close = () => {
        closeMenu( trigger, menu );
        trigger.focus();
    };
    const fill = () => list.replaceChildren( ...( typeof items === 'function' ? items() : items )
        .map( item => createActionItem( item, close ) ) );
    fill();
    trigger.addEventListener( 'click', fill );

    const container = createElement( 'div', { className, children: [ ...before, trigger, menu ] } );
    attachMenu( container, trigger, menu );
    return container;
}

export function createSplitButton( { label, onClick, menuLabel, items, variant, children } ) {
    return createMenuButton( {
        trigger: createButton( { ariaLabel: menuLabel, variant, children: [ createIcon( 'down' ) ] } ),
        label: menuLabel,
        items,
        before: [ createButton( { label, onClick, variant, children } ) ],
        className: 'split'
    } );
}

// Each onToggle resolves to whether the change was saved, so a tick never claims more than what was stored.
export function createCheckMenu( { label, items } ) {
    const trigger = createButton( { children: [ label, createIcon( 'down' ) ] } );
    const menu = createElement( 'div', { className: 'menu', attributes: { role: 'menu', 'aria-label': label } } );
    menu.hidden = true;
    menu.append( ...items.map( createCheckItem ) );

    const container = createElement( 'div', { className: 'split', children: [ trigger, menu ] } );
    attachMenu( container, trigger, menu );
    return container;
}

// Settings pages show every choice between a few options as a filled pill.
export function createPillChoice( options ) {
    return createChoice( { ...options, variant: 'filled' } );
}

export function createChoice( { label, options, selected, onSelect, variant } ) {
    const buttons = options.map( option => {
        const button = createElement( 'button', {
            attributes: { type: 'button', 'aria-pressed': String( option.value === selected ) },
            children: [ option.label ]
        } );
        button.addEventListener( 'click', async () => {
            if ( button.getAttribute( 'aria-pressed' ) === 'true' || !await onSelect( option.value ) ) return;
            for ( const other of buttons ) other.setAttribute( 'aria-pressed', String( other === button ) );
        } );
        return button;
    } );

    return createElement( 'div', {
        className: variant ? `seg ${variant}` : 'seg',
        attributes: { role: 'group', 'aria-label': label },
        children: buttons
    } );
}
