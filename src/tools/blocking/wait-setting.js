import '../../utils/block-waits.js';
import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createChoice } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { createProblemLine, createSection, createTextBlock } from '../../ui/page-parts.js';
import { createPendingBar } from '../../ui/pending-bar.js';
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
    return ACCESS_MINUTES.map( minutes => `${getWaitSeconds( length, minutes )} s for ${formatMinutes( minutes )}` ).join( ', ' );
}

function getLabel( length ) {
    return OPTIONS.find( ( { value } ) => value === length ).label;
}

export function createWaitSetting( { signal, announce } ) {
    const problem = createProblemLine();
    const row = createElement( 'div', { className: 'stacks' } );
    let saved = null;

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
        const focusedLabel = row.contains( document.activeElement ) && document.activeElement.textContent;
        row.replaceChildren(
            createTextBlock( TITLE, describeLength( saved ) ),
            createChoice( { label: TITLE, options: OPTIONS, selected: saved, onSelect: choose } )
        );
        if ( focusedLabel ) [ ...row.querySelectorAll( 'button' ) ].find( button => button.textContent === focusedLabel ).focus();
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
    const pendingBar = createPendingBar( {
        id: CHANGE_ID,
        describe: length => `Wait length changes to ${getLabel( length )}`,
        signal,
        returnFocus: () => row.querySelector( '[aria-pressed="true"]' ).focus()
    } );
    const element = createSection( {
        title: 'Getting past a block',
        description: `Removing a site, turning Blocking off or shortening the wait takes ${WEAKENING_SECONDS} seconds, ` +
            'counted while this page is in view. Making the wait longer is instant.',
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ), pendingBar, problem.element ]
    } );
    return { element, load };
}
