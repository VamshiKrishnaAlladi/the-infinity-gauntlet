import '../utils/earned-time.js';
import { createElement, createIcon } from './elements.js';

export function createSection( { title, description, action, children } ) {
    const heading = createElement( 'div', { children: [ createElement( 'h2', { children: [ title ] } ) ] } );
    if ( description ) heading.append( createElement( 'p', { className: 'muted', children: [ description ] } ) );
    return createElement( 'section', {
        className: 'sec',
        children: [
            createElement( 'div', { className: 'shead', children: [ heading, ...( action ? [ action ] : [] ) ] } ),
            ...children
        ]
    } );
}

// One line: a setting's name, its details in the room left, and its choice as a filled pill on the right.
export function createChoiceRow( { title, details, control } ) {
    return createElement( 'div', {
        className: 'choice-row',
        children: [
            createElement( 'h3', { className: 'choice-name', children: [ title ] } ),
            createElement( 'div', { className: 'choice-middle', children: details } ),
            control
        ]
    } );
}

export function createSiteMark( letter, { isLarge = false } = {} ) {
    return createElement( 'span', {
        className: isLarge ? 'site-mark' : 'site-mark small-mark',
        attributes: { 'aria-hidden': 'true' },
        children: [ letter ]
    } );
}

export function createTextBlock( title, detail, titleTag = 'h3' ) {
    const block = createElement( 'div', {
        className: 'grow',
        children: [ createElement( titleTag, { className: 'cut', children: [ title ].flat() } ) ]
    } );
    if ( detail ) block.append( createElement( 'p', { className: 'small muted', children: [ detail ].flat() } ) );
    return block;
}

// A long name is cut off, so the whole of it shows on hover.
export function createSiteText( name, detail ) {
    const block = createTextBlock( name, detail );
    block.firstChild.title = name;
    return block;
}

// Each onChange resolves to whether the change was saved, so a switch never shows more than what was stored.
export function createSwitch( { label, checked, onChange } ) {
    const input = createElement( 'input', {
        className: 'switch',
        attributes: { type: 'checkbox', role: 'switch', 'aria-label': label }
    } );
    input.checked = checked;
    input.addEventListener( 'change', async () => {
        const wanted = input.checked;
        if ( !await onChange( wanted ) ) input.checked = !wanted;
    } );
    return input;
}

// A row with a button isn't a label, or pressing its text would press the button.
export function createSettingRow( { title, description, control, tag = 'label' } ) {
    const text = createElement( 'span', { className: 'grow', children: [ createElement( 'b', { children: [ title ] } ) ] } );
    if ( description ) text.append( createElement( 'span', { className: 'small muted detail', children: [ description ] } ) );
    return createElement( tag, { children: [ text, control ] } );
}

export function createField( { id, label, type = 'text', attributes = {} } ) {
    const input = createElement( 'input', { className: 'field', attributes: { id, type, ...attributes } } );
    const element = createElement( 'div', {
        children: [ createElement( 'label', { className: 'lbl', attributes: { for: id }, children: [ label ] } ), input ]
    } );
    return { element, input };
}

// A line under the control it belongs to. It stays until the next try succeeds.
export function createProblemLine( id ) {
    const element = createElement( 'div', { attributes: { role: 'alert', ...( id && { id } ) } } );
    element.hidden = true;

    function show( text ) {
        element.hidden = false;
        element.replaceChildren( createElement( 'p', {
            className: 'error',
            children: [ createIcon( 'alert' ), createElement( 'span', { children: [ text ] } ) ]
        } ) );
    }

    function clear() {
        element.hidden = true;
        element.replaceChildren();
    }

    async function guard( action, failureText ) {
        try {
            await action();
            clear();
            return true;
        } catch ( error ) {
            console.error( `Infinity Gauntlet: ${failureText}`, error );
            show( `${failureText} ${error.message}` );
            return false;
        }
    }

    return { element, show, clear, guard };
}

function getControlName( element ) {
    return element.getAttribute( 'aria-label' ) || element.textContent;
}

// A row already in the list that is passed again is never taken out or moved, so a field being typed in
// keeps its focus, caret and composition.
function placeRows( list, rows ) {
    for ( const child of [ ...list.children ] ) {
        if ( !rows.includes( child ) ) child.remove();
    }
    rows.forEach( ( row, index ) => {
        const current = list.children[ index ];
        if ( current !== row ) list.insertBefore( row, current || null );
    } );
}

// Draws a list again without losing the person's place. If the control they were on is gone, the list
// itself takes the focus, so pressing Enter again can't act on the row that moved up.
export function replaceRows( list, rows ) {
    const focused = list.contains( document.activeElement ) ? document.activeElement : null;
    const focusedKey = focused?.closest( '[data-key]' )?.dataset.key;
    const focusedName = focused && getControlName( focused );
    placeRows( list, rows );
    if ( !focused ) return;
    if ( focused.isConnected ) {
        focused.focus();
        return;
    }

    const row = rows.find( candidate => focusedKey !== undefined && candidate.dataset.key === focusedKey );
    const controls = row ? [ ...row.querySelectorAll( 'button, a, input' ) ] : [];
    const sameControl = controls.find( control => getControlName( control ) === focusedName && !control.disabled );
    if ( sameControl ) {
        sameControl.focus();
    } else {
        list.tabIndex = -1;
        list.focus();
    }
}

export function createRow( key, children ) {
    const row = createElement( 'li', { children } );
    row.dataset.key = key;
    return row;
}

export function createEmptyRow( text ) {
    return createElement( 'li', { children: [ createElement( 'span', { className: 'muted', children: [ text ] } ) ] } );
}

// Runs one refresh at a time. Asking again meanwhile leads to one more, so the last answer wins.
export function createRefresher( refresh ) {
    let isRunning = false;
    let isStale = false;

    return async function run() {
        isStale = true;
        if ( isRunning ) return;
        isRunning = true;
        try {
            while ( isStale ) {
                isStale = false;
                await refresh();
            }
        } finally {
            isRunning = false;
        }
    };
}

// A signed balance, tinted below zero: borrowed while an open loan is being spent, otherwise owed, which
// earnings fill first.
export function createSignedTime( balanceMs, { isBorrowed = false } = {} ) {
    const earnedTime = globalThis.InfinityGauntletEarnedTime;
    const tone = earnedTime.isOwing( balanceMs ) ? ( isBorrowed ? 'borrowed' : 'owed' ) : '';
    const figure = createElement( 'b', { className: `num ${tone}`.trim(), children: [ earnedTime.formatSignedBalance( balanceMs ) ] } );
    if ( tone === 'owed' ) figure.title = 'Owed: earned time fills this first, and Spend sites wait until it is back to 0:00';
    if ( tone === 'borrowed' ) figure.title = 'Borrowed: spending below zero, up to the loan';
    return figure;
}
