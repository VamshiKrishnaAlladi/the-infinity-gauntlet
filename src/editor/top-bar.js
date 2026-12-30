import { createButton, createSplitButton } from '../ui/controls.js';
import { createElement, createIcon } from '../ui/elements.js';
import { getLibraryAddress } from '../tools/screenshots/addresses.js';
import { CAPTURE_TIME_LABEL } from '../tools/screenshots/settings.js';
import { createIconButton, createRule } from './toolbar.js';

const UNTITLED = 'Untitled Page';
const COPIED_MS = 2000;
const STATUS_TEXT = { saved: 'Saved', saving: 'Saving\u2026', failed: 'Not saved' };

export function createBackLink( className = 'btn quiet' ) {
    return createElement( 'a', {
        className,
        attributes: { href: getLibraryAddress() },
        children: [ createIcon( 'back' ), createElement( 'span', { className: 'name', children: [ 'Back to library' ] } ) ]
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

function createOutputControls( { onDelete, onCopy, onExport, onExportOriginal, getIsTimeIncluded, onTimeToggle } ) {
    return [
        createIconButton( { icon: 'trash', ariaLabel: 'Delete screenshot', onClick: onDelete } ),
        createCopyButton( onCopy ),
        createSplitButton( {
            variant: 'primary',
            children: [ createIcon( 'save' ), createElement( 'span', { className: 'name', children: [ 'Export' ] } ) ],
            onClick: onExport,
            menuLabel: 'More export options',
            items: () => [
                { label: 'Edited image', hint: 'With redactions and marks', onSelect: onExport },
                { label: 'Original image', hint: 'Shows everything you covered', onSelect: onExportOriginal },
                { isDivider: true },
                {
                    label: CAPTURE_TIME_LABEL, hint: 'Only in saved files, not in the title',
                    checked: getIsTimeIncluded(), onToggle: onTimeToggle
                }
            ]
        } )
    ];
}

// The bar while a screenshot loads, or when there is none.
export function createIdleTopBar() {
    const controls = createOutputControls( { getIsTimeIncluded: () => true } );
    for ( const control of controls ) {
        for ( const button of control.matches( 'button' ) ? [ control ] : control.querySelectorAll( '.btn' ) ) button.disabled = true;
    }
    return createElement( 'header', {
        className: 'ebar',
        children: [ createBackLink(), createElement( 'span', { className: 'grow' } ), ...controls ]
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

export function createTopBar( { title, onTitleChange, onLeave, onMove, ...actions } ) {
    const back = createBackLink();
    back.addEventListener( 'click', onLeave );
    const status = createElement( 'span', { className: 'small save-status' } );
    const newer = createIconButton( { icon: 'left', ariaLabel: 'Newer screenshot', onClick: () => onMove( -1 ) } );
    const older = createIconButton( { icon: 'right', ariaLabel: 'Older screenshot', onClick: () => onMove( 1 ) } );
    const position = createElement( 'span', { className: 'small muted num' } );
    newer.disabled = true;
    older.disabled = true;

    const element = createElement( 'header', {
        className: 'ebar',
        children: [
            back, createRule(),
            createElement( 'h1', { className: 'sr', children: [ 'Edit screenshot' ] } ),
            createTitleField( title, onTitleChange ), status, createElement( 'span', { className: 'grow' } ),
            newer, position, older, createRule(), ...createOutputControls( actions )
        ]
    } );
    return {
        element,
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
