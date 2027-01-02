import { cancelSlowChange, getSlowChange, watchSlowChanges } from '../utils/slow-changes.js';
import { createElement, createIcon } from './elements.js';

const SECONDS_PER_MINUTE = 60;

// A countdown's seconds as m:ss, such as 0:42.
export function formatCountdown( seconds ) {
    const minutes = Math.floor( seconds / SECONDS_PER_MINUTE );
    return `${minutes}:${String( seconds % SECONDS_PER_MINUTE ).padStart( 2, '0' )}`;
}

// A gold chip for a change that is waiting: what is about to happen and when, then a button that stops it.
// It takes the place of the details or status of whatever is changing while the countdown runs.
export function createPendingChip( { keepLabel = 'Keep as it is', keepName = keepLabel, onKeep } ) {
    const status = createElement( 'span', { className: 'chip-status' } );
    const keep = createElement( 'button', {
        className: 'chip-keep',
        attributes: { type: 'button', 'aria-label': keepName },
        children: [ createIcon( 'undo' ), keepLabel ]
    } );
    keep.addEventListener( 'click', onKeep );
    const element = createElement( 'span', {
        className: 'pending-chip',
        children: [ status, createElement( 'span', { className: 'chip-divider', attributes: { 'aria-hidden': 'true' } } ), keep ]
    } );
    return { element, keep, show: children => status.replaceChildren( ...children ) };
}

// A chip that follows one slow change: shown only while it waits. `describe` gets the change's value and the
// time left as m:ss, and returns the chip's status. `onChange` hears whether it is waiting, so the details it
// stands in for can hide. When it goes away with the focus on it, `returnFocus` hands the focus on.
export function createPendingStatus( { id, describe, keepName, signal, onChange = () => { }, returnFocus } ) {
    const chip = createPendingChip( { keepName, onKeep: () => cancelSlowChange( id ) } );

    function show() {
        const change = getSlowChange( id );
        const hadFocus = chip.element.contains( document.activeElement );
        chip.element.hidden = !change;
        if ( change ) chip.show( describe( change.value, formatCountdown( change.remaining ) ) );
        onChange( Boolean( change ) );
        if ( !change && hadFocus ) returnFocus();
    }

    watchSlowChanges( show, signal );
    show();
    return chip.element;
}
