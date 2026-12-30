import { createButton, createSplitButton } from '../ui/controls.js';
import { createElement, createIcon } from '../ui/elements.js';
import { createSwitch } from '../ui/page-parts.js';
import { getLibraryAddress } from '../tools/screenshots/addresses.js';
import { createIconButton, createRule } from './toolbar.js';

const UNTITLED = 'Untitled Page';
const BACK_LABEL = 'Back to library';
const TIME_NOTE = 'Adds the capture time to the saved file\u2019s name';
const TIME_NOTE_ID = 'time-note';
const COPIED_MS = 2000;
const STATUS_TEXT = { saved: 'Saved', saving: 'Saving\u2026', failed: 'Not saved' };

export function createLibraryLink() {
    return createElement( 'a', {
        className: 'btn', attributes: { href: getLibraryAddress() }, children: [ createIcon( 'back' ), BACK_LABEL ]
    } );
}

function createBackArrow() {
    return createElement( 'a', {
        className: 'btn quiet icon-only',
        attributes: { href: getLibraryAddress(), 'aria-label': BACK_LABEL, title: BACK_LABEL },
        children: [ createIcon( 'back' ) ]
    } );
}

function createCopyButton( onCopy ) {
    const name = createElement( 'span', { className: 'name', children: [ 'Copy' ] } );
    let timer = null;
    return createButton( {
        children: [ createIcon( 'copy' ), name ],
        async onClick() {
            if ( !await onCopy() ) return;
            name.textContent = 'Copied';
            clearTimeout( timer );
            timer = setTimeout( () => { name.textContent = 'Copy'; }, COPIED_MS );
        }
    } );
}

function createOutputControls( { onDelete, onCopy, onExport, onExportOriginal } ) {
    return [
        createIconButton( { icon: 'trash', ariaLabel: 'Delete screenshot', onClick: onDelete } ),
        createCopyButton( onCopy ),
        createSplitButton( {
            variant: 'primary',
            children: [ createIcon( 'save' ), createElement( 'span', { className: 'name', children: [ 'Export' ] } ) ],
            onClick: onExport,
            menuLabel: 'More export options',
            items: [
                { label: 'Edited image', hint: 'With redactions and marks', onSelect: onExport },
                { label: 'Original image', hint: 'Shows everything you covered', onSelect: onExportOriginal }
            ]
        } )
    ];
}

// The bar while a screenshot loads, or when there is none.
export function createIdleTopBar() {
    const controls = createOutputControls( {} );
    for ( const control of controls ) {
        for ( const button of control.matches( 'button' ) ? [ control ] : control.querySelectorAll( '.btn' ) ) button.disabled = true;
    }
    return createElement( 'header', {
        className: 'ebar',
        children: [ createBackArrow(), createElement( 'span', { className: 'grow' } ), ...controls ]
    } );
}

function createTitleField( title, onChange ) {
    const input = createElement( 'input', { className: 'etitle', attributes: { 'aria-label': 'Screenshot title', value: title } } );
    let saved = title;
    input.addEventListener( 'change', () => {
        const next = input.value.replace( /\s+/g, ' ' ).trim() || UNTITLED;
        input.value = next;
        if ( next === saved ) return;
        saved = next;
        onChange( next );
    } );
    input.addEventListener( 'keydown', event => {
        if ( event.key === 'Escape' ) input.value = saved;
        if ( event.key === 'Escape' || event.key === 'Enter' ) input.blur();
    } );
    return input;
}

function createTimeSwitch( isTimeIncluded, onToggle ) {
    const label = 'Include capture time';
    const control = createSwitch( { label, checked: isTimeIncluded, onChange: onToggle } );
    control.setAttribute( 'aria-describedby', TIME_NOTE_ID );
    const note = createElement( 'span', { attributes: { id: TIME_NOTE_ID }, children: [ TIME_NOTE ] } );
    note.hidden = true;
    const element = createElement( 'label', {
        className: 'small time-switch', attributes: { title: TIME_NOTE }, children: [ control, label, note ]
    } );
    return { element, control };
}

export function createTopBar( { title, onTitleChange, isTimeIncluded, onTimeToggle, onLeave, onMove, ...actions } ) {
    const back = createBackArrow();
    back.addEventListener( 'click', onLeave );
    const status = createElement( 'span', { className: 'small save-status' } );
    const timeSwitch = createTimeSwitch( isTimeIncluded, onTimeToggle );
    const newer = createIconButton( { icon: 'left', ariaLabel: 'Newer screenshot', onClick: () => onMove( -1 ) } );
    const older = createIconButton( { icon: 'right', ariaLabel: 'Older screenshot', onClick: () => onMove( 1 ) } );
    const position = createElement( 'span', { className: 'small muted num position' } );
    newer.disabled = true;
    older.disabled = true;

    const element = createElement( 'header', {
        className: 'ebar',
        children: [
            back,
            createElement( 'h1', { className: 'sr', children: [ 'Edit screenshot' ] } ),
            createElement( 'div', { className: 'title-group', children: [ createTitleField( title, onTitleChange ), status ] } ),
            timeSwitch.element, newer, position, older, createRule(), ...createOutputControls( actions )
        ]
    } );
    return {
        element,
        showTimeIncluded( isIncluded ) {
            timeSwitch.control.checked = isIncluded;
        },
        showStatus( state ) {
            status.textContent = STATUS_TEXT[ state ];
            status.dataset.state = state;
        },
        showPosition( index, count ) {
            newer.disabled = index <= 0;
            older.disabled = index < 0 || index >= count - 1;
            position.textContent = index < 0 ? '' : `${index + 1} of ${count}`;
        }
    };
}
