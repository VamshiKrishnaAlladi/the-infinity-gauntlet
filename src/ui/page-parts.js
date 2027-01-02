import '../utils/earned-time.js';
import { createElement, createIcon } from './elements.js';

// Every page starts the same way: its mark, its name with any line about it, and its control on the right.
export function createPageHeader( { mark, title, description, pending, control, problem } ) {
    const heading = createElement( 'h1', { attributes: { tabindex: '-1' }, children: [ title ] } );
    const text = createElement( 'div', { className: 'grow', children: [ heading, ...[ description, pending ].filter( Boolean ) ] } );
    return createElement( 'header', {
        children: [
            createElement( 'div', { className: 'phead', children: [ mark, text, ...( control ? [ control ] : [] ) ] } ),
            ...( problem ? [ problem ] : [] )
        ]
    } );
}

// The line under a page's name stays one line: on a narrow window it's cut short, with all of it on hover.
export function createPageLine( text ) {
    return showWholeWhenCut( createElement( 'p', { className: 'muted cut', children: [ text ] } ) );
}

// A section's description sits on its name's line, like a row's details, and is cut short before the name is.
// An action beside the name takes no more height than the name, so every first row lines up.
export function createSection( { title, description, action, children } ) {
    const parts = [ createElement( 'h2', { children: [ title ] } ) ];
    if ( description ) parts.push( showWholeWhenCut( createElement( 'p', { className: 'muted cut', children: [ description ] } ) ) );
    const heading = createElement( 'div', { className: 'shead-text', children: parts } );
    const actions = action ? [ createElement( 'div', { className: 'shead-action', children: [ action ] } ) ] : [];
    return createElement( 'section', {
        className: 'sec',
        children: [ createElement( 'div', { className: 'shead', children: [ heading, ...actions ] } ), ...children ]
    } );
}

// The box every list and group of settings sits in.
export function createRowsBox( { tag = 'div', label, role, rows = [] } = {} ) {
    const attributes = { ...( role && { role } ), ...( label && { 'aria-label': label } ) };
    return createElement( tag, { className: 'box rows', attributes, children: rows } );
}

// Cut short with an ellipsis when the row is narrow, so the whole name stays in its tooltip.
export function createRowName( name ) {
    return createElement( 'span', { className: 'row-name', attributes: { title: name }, children: [ name ] } );
}

export function createRowDetails( children = [], { isWhole = false } = {} ) {
    return createElement( 'span', { className: isWhole ? 'row-details whole' : 'row-details', children } );
}

// Text cut short shows all of itself on hover. Text that fits has no tooltip, so the row's own stays in reach.
function showWholeWhenCut( element ) {
    element.addEventListener( 'pointerenter', () => {
        if ( element.scrollWidth > element.clientWidth ) element.title = element.textContent;
        else element.removeAttribute( 'title' );
    } );
    return element;
}

// Every row is one line: its name, its details right after it, and its controls at the far end. Details are cut
// short first; whole details, such as a countdown, stay in full and the name gives way instead. Whatever else
// follows the name, such as a waiting change's chip, sits on the same line.
export function createRowText( { title, details, isWhole = false, after = [], tag = 'h3' } ) {
    const parts = [ showWholeWhenCut( createElement( tag, { className: 'row-name', children: [ title ].flat() } ) ) ];
    if ( details !== undefined && details !== null ) {
        const isBuilt = details instanceof Element && details.classList.contains( 'row-details' );
        parts.push( showWholeWhenCut( isBuilt ? details : createRowDetails( [ details ].flat(), { isWhole } ) ) );
    }
    return createElement( 'div', { className: 'row-text', children: [ ...parts, ...after ] } );
}

// One line: a setting's name, its details beside it, and its choice as a filled pill on the right.
export function createChoiceRow( { title, details, after, control } ) {
    return createElement( 'div', {
        className: 'choice-row',
        children: [ createRowText( { title, details, after } ), control ]
    } );
}

export function createSiteMark( letter, { isLarge = false } = {} ) {
    return createElement( 'span', {
        className: isLarge ? 'site-mark' : 'site-mark small-mark',
        attributes: { 'aria-hidden': 'true' },
        children: [ letter ]
    } );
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

export function createSettingRow( { lead, title, description, control, className } ) {
    const text = createRowText( { title, details: description, tag: 'span' } );
    return createElement( 'label', { className, children: [ ...( lead ? [ lead ] : [] ), text, ...( control ? [ control ] : [] ) ] } );
}

// A row whose text sits beside a button, so it can't be a label: pressing the text would press the button.
export function createActionRow( { text, control } ) {
    return createElement( 'div', {
        className: 'stacks',
        children: [ showWholeWhenCut( createElement( 'span', { className: 'grow cut', children: [ text ] } ) ), control ]
    } );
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
