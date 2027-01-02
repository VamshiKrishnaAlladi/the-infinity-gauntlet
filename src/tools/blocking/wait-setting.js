import '../../utils/block-waits.js';
import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createChoice } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { createProblemLine, createSection } from '../../ui/page-parts.js';
import { createPendingStatus } from '../../ui/pending-chip.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';
import { cancelSlowChange, getSlowChange, startSlowChange } from '../../utils/slow-changes.js';
import { WEAKENING_SECONDS } from './weakening.js';

const { WAIT_LENGTH_KEY, ACCESS_MINUTES, getWaitLength, getWaitSeconds, isShorterWait } = globalThis.InfinityGauntletBlockWaits;
const { formatMinutes } = globalThis.InfinityGauntletEarnedTime;
const CHANGE_ID = 'wait-length';
const TITLE = 'Length of the wait';
const OPTIONS = [
    { value: 'short', label: 'Short' }, { value: 'standard', label: 'Standard' }, { value: 'long', label: 'Long' }
];

function describeLength( length ) {
    return ACCESS_MINUTES.map( minutes => `${getWaitSeconds( length, minutes )} s for ${formatMinutes( minutes )}` ).join( ' \u00b7 ' );
}

function getLabel( length ) {
    return OPTIONS.find( ( { value } ) => value === length ).label;
}

export function createWaitSetting( { signal, announce } ) {
    const problem = createProblemLine();
    const details = createElement( 'span', { className: 'wait-details' } );
    const choice = createElement( 'div', { className: 'wait-choice' } );
    let saved = null;
    let pendingLength = null;

    async function save( length ) {
        const isSaved = await problem.guard(
            () => saveSettings( { [ WAIT_LENGTH_KEY ]: length } ), 'Couldn\u2019t save it.'
        );
        if ( isSaved ) announce( `The wait is now ${getLabel( length ).toLowerCase()}.` );
    }

    async function choose( length ) {
        if ( isShorterWait( length, saved ) ) {
            startSlowChange( CHANGE_ID, { seconds: WEAKENING_SECONDS, value: length, apply: () => save( length ) } );
            announce( `The wait changes to ${getLabel( length ).toLowerCase()} in ${WEAKENING_SECONDS} seconds.` );
        } else {
            cancelSlowChange( CHANGE_ID );
            await save( length );
        }
        // The choice moves when the saved value does, which load shows.
        return false;
    }

    function show() {
        const focusedLabel = choice.contains( document.activeElement ) && document.activeElement.textContent;
        details.textContent = describeLength( saved );
        choice.replaceChildren( createChoice( { label: TITLE, options: OPTIONS, selected: saved, onSelect: choose, variant: 'filled' } ) );
        markPending();
        if ( focusedLabel ) [ ...choice.querySelectorAll( 'button' ) ].find( button => button.textContent === focusedLabel ).focus();
    }

    // The choice in force keeps its look; the one waiting to apply is outlined.
    function markPending() {
        for ( const button of choice.querySelectorAll( 'button' ) ) {
            button.classList.toggle( 'pending-choice', Boolean( pendingLength ) && button.textContent === getLabel( pendingLength ) );
        }
    }

    async function load() {
        const length = getWaitLength( await readSettings( { [ WAIT_LENGTH_KEY ]: undefined } ) );
        if ( length === saved ) return;
        saved = length;
        const pending = getSlowChange( CHANGE_ID );
        if ( pending && !isShorterWait( pending.value, saved ) ) cancelSlowChange( CHANGE_ID );
        show();
    }

    watchStorage( {
        isRelevant: key => key === WAIT_LENGTH_KEY,
        onChange: () => load().catch( error => console.error( 'Main page: Error reading the length of the wait:', error ) ),
        signal
    } );
    const pending = createPendingStatus( {
        id: CHANGE_ID,
        describe: ( length, time ) => [ createElement( 'b', { children: [ getLabel( length ) ] } ), ` applies in ${time}` ],
        keepName: 'Keep the wait as it is',
        signal,
        onChange( isPending ) {
            pendingLength = isPending ? getSlowChange( CHANGE_ID ).value : null;
            details.hidden = isPending;
            markPending();
        },
        returnFocus: () => choice.querySelector( '[aria-pressed="true"]' ).focus()
    } );
    const row = createElement( 'div', { className: 'wait-row', children: [
        createElement( 'h3', { className: 'wait-name', children: [ TITLE ] } ),
        createElement( 'div', { className: 'wait-middle', children: [ details, pending ] } ),
        choice
    ] } );
    const element = createSection( {
        title: 'Getting past a block',
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ), problem.element ]
    } );
    return { element, load };
}
