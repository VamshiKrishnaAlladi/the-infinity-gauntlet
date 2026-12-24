import { createElement, createIcon } from './elements.js';

export function createButton( { label, ariaLabel, onClick, children = [ label ] } ) {
    const button = createElement( 'button', { className: 'btn', attributes: { type: 'button' }, children } );
    if ( ariaLabel ) button.setAttribute( 'aria-label', ariaLabel );
    if ( onClick ) button.addEventListener( 'click', onClick );
    return button;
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

function openMenu( trigger, menu ) {
    menu.classList.remove( 'up' );
    menu.hidden = false;
    trigger.setAttribute( 'aria-expanded', 'true' );
    const isPastEdge = menu.getBoundingClientRect().bottom > document.body.getBoundingClientRect().bottom;
    menu.classList.toggle( 'up', isPastEdge );
    getMenuItems( menu )[ 0 ].focus();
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

function createActionItem( { label, hint, onSelect }, close ) {
    const item = createElement( 'button', {
        attributes: { type: 'button', role: 'menuitem', tabindex: '-1' },
        children: [ label, createElement( 'span', { className: 'hint', attributes: { title: hint }, children: [ hint ] } ) ]
    } );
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

export function createSplitButton( { label, onClick, menuLabel, items } ) {
    const trigger = createButton( { ariaLabel: menuLabel, children: [ createIcon( 'down' ) ] } );
    const menu = createElement( 'div', { className: 'menu', attributes: { role: 'menu', 'aria-label': menuLabel } } );
    menu.hidden = true;
    const close = () => {
        closeMenu( trigger, menu );
        trigger.focus();
    };
    menu.append( ...items.map( item => createActionItem( item, close ) ) );

    const split = createElement( 'div', {
        className: 'split',
        children: [ createButton( { label, onClick } ), trigger, menu ]
    } );
    attachMenu( split, trigger, menu );
    return split;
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

export function createChoice( { label, options, selected, onSelect } ) {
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
        className: 'seg',
        attributes: { role: 'group', 'aria-label': label },
        children: buttons
    } );
}
