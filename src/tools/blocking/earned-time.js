import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createButton } from '../../ui/controls.js';
import { createElement, createIcon } from '../../ui/elements.js';
import {
    createEmptyRow, createField, createProblemLine, createRefresher, createRow, createSection, createSiteText, replaceRows
} from '../../ui/page-parts.js';
import { readSettings, saveSettings } from '../../utils/settings-store.js';
import { cancelSlowChange, getSlowChange, getSlowChangeIds, startSlowChange, watchSlowChanges } from '../../utils/slow-changes.js';
import { requestFromWorker } from '../worker-request.js';
import { createChoicePrompt } from './choice-prompt.js';
import { getEntryTitle, toEntry } from './entries.js';
import { WEAKENING_SECONDS } from './weakening.js';

const earnedTime = globalThis.InfinityGauntletEarnedTime;
const { LABELS, GROUPS_KEY, BLOCK_LIST_KEY, LIMITS } = earnedTime;
const EDIT_PREFIX = 'group-edit:';
const DELETE_PREFIX = 'group-delete:';
const NUMBER_FIELDS = [
    { name: 'expiryDays', unit: 'days', label: 'Earned time expires after', after: 'days' },
    { name: 'capMinutes', unit: 'minutes', label: 'Balance holds at most', after: 'min' }
];

export const EARNED_TIME_KEYS = [ GROUPS_KEY, earnedTime.BALANCES_KEY ];

function countOf( count, singular, plural ) {
    return `${count} ${count === 1 ? singular : plural}`;
}

function describeGroup( group ) {
    return [
        countOf( group.earnSites.length, LABELS.earnSite, LABELS.earnSites ),
        countOf( group.spendSites.length, LABELS.spendSite, LABELS.spendSites ),
        earnedTime.formatRate( group )
    ].join( ' \u00b7 ' );
}

function createGroupId() {
    return `group-${Date.now().toString( 36 )}-${Math.random().toString( 36 ).slice( 2, 8 )}`;
}

async function readGroups() {
    return earnedTime.readGroups( await readSettings( { [ GROUPS_KEY ]: undefined, [ BLOCK_LIST_KEY ]: [] } ) );
}

async function readBlockList() {
    return ( await readSettings( { [ BLOCK_LIST_KEY ]: [] } ) )[ BLOCK_LIST_KEY ];
}

function describeBlockListClashes( group, blockedUrls ) {
    return earnedTime.findBlockListClashes( group, blockedUrls ).map( ( { role, entry } ) => ( {
        role, entry, text: `${entry} is on the block list, so it is hard-blocked.`
    } ) );
}

function saveGroups( groups ) {
    return saveSettings( { [ GROUPS_KEY ]: groups } );
}

// ---------- the editor ----------

function createSitesField( { id, label, placeholder } ) {
    const input = createElement( 'textarea', {
        className: 'field sites-field',
        attributes: {
            id, rows: '3', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
            placeholder, 'aria-describedby': 'group-problem'
        }
    } );
    const element = createElement( 'div', { children: [
        createElement( 'label', { className: 'lbl', attributes: { for: id }, children: [ label ] } ),
        input
    ] } );
    return { element, input };
}

function createNumberInput( { name, label } ) {
    const [ lowest, highest ] = LIMITS[ name ];
    return createElement( 'input', {
        className: 'field number',
        attributes: {
            id: `group-${name}`, type: 'number', min: String( lowest ), max: String( highest ), step: '1',
            inputmode: 'numeric', 'aria-label': label, 'aria-describedby': 'group-problem'
        }
    } );
}

function createInlineField( { id, label, input, after } ) {
    return createElement( 'div', { className: 'inline-field', children: [
        createElement( 'label', { className: 'small muted', attributes: { for: id }, children: [ label ] } ),
        input,
        ...( after ? [ createElement( 'span', { className: 'small muted', children: [ after ] } ) ] : [] )
    ] } );
}

// Reads one address per line, as entries to save, or the first line that isn't an address.
export function readSites( text ) {
    const entries = [];
    for ( const line of text.split( /[\n,]/ ).map( part => part.trim() ).filter( Boolean ) ) {
        const entry = toEntry( line, 'section' );
        if ( !entry ) return { invalid: line };
        if ( !entries.some( existing => existing.toLowerCase() === entry.toLowerCase() ) ) entries.push( entry );
    }
    return { entries };
}

function createEditor( { onSave, onCancel } ) {
    const problem = createProblemLine( 'group-problem' );
    const prompt = createChoicePrompt( 'Sites on the block list' );
    const name = createField( { id: 'group-name', label: 'Group name', attributes: { autocomplete: 'off', maxlength: '60' } } );
    const earnSites = createSitesField( { id: 'earn-sites', label: LABELS.earnSites, placeholder: 'linkedin.com/learning' } );
    const spendSites = createSitesField( { id: 'spend-sites', label: LABELS.spendSites, placeholder: 'youtube.com' } );
    const rate = createElement( 'input', {
        className: 'field rate',
        attributes: {
            id: 'group-rate', autocomplete: 'off', spellcheck: 'false', placeholder: '1 : 1',
            'aria-describedby': 'group-rate-hint group-problem'
        }
    } );
    const numbers = Object.fromEntries( NUMBER_FIELDS.map( ( { name: field, label } ) => [ field, createNumberInput( { name: field, label } ) ] ) );
    const more = createElement( 'details', { className: 'more', children: [
        createElement( 'summary', { className: 'small muted', children: [ 'More' ] } ),
        ...NUMBER_FIELDS.map( ( { name: field, label, after } ) => createInlineField( {
            id: `group-${field}`, label, input: numbers[ field ], after
        } ) )
    ] } );
    const heading = createElement( 'h3', { attributes: { tabindex: '-1' } } );
    const save = createElement( 'button', { className: 'btn primary', attributes: { type: 'submit' }, children: [ 'Save group' ] } );
    const form = createElement( 'form', {
        className: 'box editor',
        attributes: { novalidate: '', 'aria-label': 'Group' },
        children: [
            heading,
            name.element,
            createElement( 'div', { className: 'site-fields', children: [ earnSites.element, spendSites.element ] } ),
            createInlineField( { id: 'group-rate', label: 'Rate', input: rate, after: createElement( 'span', {
                attributes: { id: 'group-rate-hint' }, children: [ 'earn : spend, such as 2 : 1 or \u00d70.5' ]
            } ) } ),
            more,
            problem.element,
            prompt.element,
            createElement( 'div', { className: 'actions', children: [
                save, createButton( { label: 'Cancel', variant: 'quiet', onClick: () => onCancel( editing ) } )
            ] } )
        ]
    } );
    form.hidden = true;
    let editing = null;

    function markInvalid( input ) {
        for ( const field of form.querySelectorAll( '.field' ) ) field.setAttribute( 'aria-invalid', String( field === input ) );
        if ( input && more.contains( input ) ) more.open = true;
        input?.focus();
    }

    function readNumbers() {
        const ratio = earnedTime.parseRate( rate.value );
        if ( !ratio ) return { input: rate, text: 'Enter the rate as earn : spend, such as 2 : 1, or a factor such as \u00d70.5.' };
        const values = { ...ratio };
        for ( const { name: field, unit } of NUMBER_FIELDS ) {
            const value = Number( numbers[ field ].value );
            const [ lowest, highest ] = LIMITS[ field ];
            if ( !Number.isInteger( value ) || value < lowest || value > highest ) {
                return { input: numbers[ field ], text: `Enter whole ${unit} from ${lowest} to ${highest}.` };
            }
            values[ field ] = value;
        }
        return { values };
    }

    function readDraft() {
        const sites = {};
        for ( const [ field, input ] of [ [ 'earnSites', earnSites.input ], [ 'spendSites', spendSites.input ] ] ) {
            const { entries, invalid } = readSites( input.value );
            if ( invalid ) return { input, text: `\u201c${invalid}\u201d isn\u2019t an address. Enter one such as example.com.` };
            sites[ field ] = entries;
        }
        const { values, ...numberProblem } = readNumbers();
        if ( !values ) return numberProblem;
        return { group: earnedTime.normalizeGroup( { id: editing.id, name: name.input.value, ...sites, ...values } ) };
    }

    form.addEventListener( 'submit', async event => {
        event.preventDefault();
        const draft = readDraft();
        if ( !draft.group ) {
            problem.show( draft.text );
            markInvalid( draft.input );
            return;
        }
        prompt.hide();
        showFailure( await onSave( draft.group, editing.previous ) );
    } );
    form.addEventListener( 'input', () => {
        problem.clear();
        prompt.hide();
        markInvalid( null );
    } );

    function showFailure( failure ) {
        if ( !failure ) return;
        problem.show( failure.text );
        markInvalid( failure.role === 'earn' ? earnSites.input : failure.role === 'spend' ? spendSites.input : null );
    }

    function open( group ) {
        const values = group || { ...earnedTime.DEFAULTS, name: '', earnSites: [], spendSites: [] };
        editing = { id: group?.id || createGroupId(), previous: group || null };
        heading.textContent = group ? `Edit ${group.name}` : 'New group';
        name.input.value = values.name;
        earnSites.input.value = values.earnSites.join( '\n' );
        spendSites.input.value = values.spendSites.join( '\n' );
        rate.value = earnedTime.formatRate( values );
        for ( const { name: field } of NUMBER_FIELDS ) numbers[ field ].value = String( values[ field ] );
        more.open = false;
        problem.clear();
        prompt.hide();
        markInvalid( null );
        form.hidden = false;
        name.input.focus();
    }

    function close() {
        form.hidden = true;
        editing = null;
    }

    return {
        element: form, open, close, showFailure, ask: prompt.ask, isOpen: () => !form.hidden, getEditingId: () => editing?.id
    };
}

// ---------- the list ----------

export function createEarnedTimeSection( { signal, announce } ) {
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Earned time groups' } } );
    const listProblem = createProblemLine();
    const counts = new Map();
    let groups = [];
    let balances = {};
    let debts = {};
    let focusAfterLoad = null;

    function getPendingIds() {
        return getSlowChangeIds().filter( id => id.startsWith( EDIT_PREFIX ) || id.startsWith( DELETE_PREFIX ) );
    }

    // `unblock` are block list entries to remove first, because the person chose this group over them.
    async function applyGroup( group, unblock ) {
        for ( const entry of unblock ) await requestFromWorker( { type: 'removeUrl', url: entry } );
        const [ latest, blockedUrls ] = await Promise.all( [ readGroups(), readBlockList() ] );
        const others = latest.filter( other => other.id !== group.id );
        const [ problem ] = [ ...earnedTime.findGroupProblems( group, others ), ...describeBlockListClashes( group, blockedUrls ) ];
        if ( problem ) return problem;
        const index = latest.findIndex( other => other.id === group.id );
        await saveGroups( index === -1 ? [ ...latest, group ] : latest.map( other => ( other.id === group.id ? group : other ) ) );
        return null;
    }

    // Taking a site off the block list weakens it, so that waits too.
    async function commitGroup( group, previous, unblock ) {
        if ( earnedTime.isWeakerGroup( group, previous ) || unblock.length > 0 ) {
            startSlowChange( `${EDIT_PREFIX}${group.id}`, {
                seconds: WEAKENING_SECONDS,
                value: JSON.stringify( { group, unblock } ),
                apply: () => listProblem.guard( async () => {
                    const failure = await applyGroup( group, unblock );
                    if ( failure ) throw new Error( failure.text );
                    announce( `Changes to ${group.name} saved.` );
                }, `Couldn\u2019t save ${group.name}.` )
            } );
            announce( `Changes to ${group.name} apply in ${WEAKENING_SECONDS} seconds.` );
        } else {
            let failure = null;
            const isSaved = await listProblem.guard( async () => { failure = await applyGroup( group, [] ); }, 'Couldn\u2019t save it.' );
            if ( failure ) return failure;
            if ( !isSaved ) return { text: 'Couldn\u2019t save it. Try again.' };
            cancelSlowChange( `${EDIT_PREFIX}${group.id}` );
            announce( previous ? `${group.name} saved.` : `${group.name} added.` );
        }
        editor.close();
        focusAfterLoad = { key: group.id, name: `Edit ${group.name}` };
        await refresh();
        return null;
    }

    function askAboutBlockList( group, previous, clashes ) {
        const unblock = [ ...new Set( clashes.map( clash => clash.blockEntry ) ) ];
        const roles = [ ...new Set( clashes.map( clash => clash.role ) ) ];
        const label = roles.length === 1 && roles[ 0 ] === 'earn' ? LABELS.earnSite : LABELS.spendSite;
        const article = label === LABELS.earnSite ? 'an' : 'a';
        const [ first ] = clashes;
        const text = clashes.length === 1
            ? `${getEntryTitle( first.entry )} is on the block list, which hard-blocks it. ` +
                `Make it ${article} ${label} and take it off the block list, or keep it hard-blocked?`
            : `${clashes.map( clash => getEntryTitle( clash.entry ) ).join( ', ' )} are on the block list, which hard-blocks them. ` +
                'Move them into this group and off the block list, or keep them hard-blocked?';
        const without = {
            ...group,
            earnSites: group.earnSites.filter( entry => !clashes.some( clash => clash.role === 'earn' && clash.entry === entry ) ),
            spendSites: group.spendSites.filter( entry => !clashes.some( clash => clash.role === 'spend' && clash.entry === entry ) )
        };
        editor.ask( text, [
            {
                label: clashes.length === 1 ? `Make it ${article} ${label}` : 'Move them into this group',
                isPrimary: true,
                onSelect: () => commitGroup( group, previous, unblock ).then( editor.showFailure )
            },
            {
                label: clashes.length === 1 ? 'Keep it hard-blocked' : 'Keep them hard-blocked',
                onSelect: () => commitGroup( without, previous, [] ).then( editor.showFailure )
            }
        ] );
    }

    async function saveGroup( group, previous ) {
        const others = groups.filter( other => other.id !== group.id );
        const [ problem ] = earnedTime.findGroupProblems( group, others );
        if ( problem ) return problem;
        const clashes = earnedTime.findBlockListClashes( group, await readBlockList() );
        if ( clashes.length > 0 ) {
            askAboutBlockList( group, previous, clashes );
            return null;
        }
        return commitGroup( group, previous, [] );
    }

    async function deleteGroup( group ) {
        const isDeleted = await listProblem.guard( async () => {
            const latest = await readGroups();
            await saveGroups( latest.filter( other => other.id !== group.id ) );
        }, `Couldn\u2019t delete ${group.name}.` );
        if ( isDeleted ) announce( `${group.name} deleted.` );
    }

    function askToDelete( group ) {
        const balance = earnedTime.formatBalance( balances[ group.id ] || 0 );
        const question = `Delete \u201c${group.name}\u201d? Its ${LABELS.balance.toLowerCase()} of ${balance} will be discarded.`;
        if ( !window.confirm( question ) ) return;
        if ( editor.getEditingId() === group.id ) editor.close();
        // Without Spend sites, deleting a group can't open anything, so it needn't wait.
        if ( group.spendSites.length === 0 ) {
            deleteGroup( group ).then( refresh );
            return;
        }
        focusAfterLoad = { key: group.id, name: `Keep ${group.name}` };
        startSlowChange( `${DELETE_PREFIX}${group.id}`, { seconds: WEAKENING_SECONDS, apply: () => deleteGroup( group ) } );
        announce( `${group.name} will be deleted in ${WEAKENING_SECONDS} seconds.` );
    }

    function createBalance( group ) {
        const debt = debts[ group.id ] > 0
            ? [ createElement( 'span', { className: 'small debt', children: [ `Owes ${earnedTime.formatBalance( debts[ group.id ] )}` ] } ) ]
            : [ createElement( 'span', { className: 'small muted', children: [ LABELS.balance ] } ) ];
        return createElement( 'span', { className: 'balance', children: [
            createElement( 'b', { className: 'num', children: [ earnedTime.formatBalance( balances[ group.id ] || 0 ) ] } ),
            ...debt
        ] } );
    }

    function createPendingRow( group, changeId, text, keepLabel ) {
        const count = createElement( 'span', { className: 'num', children: [ getSlowChange( changeId ).remaining ] } );
        counts.set( changeId, count );
        const keep = createButton( {
            label: keepLabel,
            ariaLabel: `${keepLabel} ${group.name}`,
            onClick() {
                focusAfterLoad = { key: group.id, name: `Edit ${group.name}` };
                cancelSlowChange( changeId );
            }
        } );
        return createRow( group.id, [ createSiteText( group.name, [ text, count, ' s' ] ), createBalance( group ), keep ] );
    }

    // A new group that waits isn't saved yet, so its row comes from the change itself.
    function findWaitingNewGroups() {
        return getPendingIds()
            .filter( id => id.startsWith( EDIT_PREFIX ) && !groups.some( group => id === `${EDIT_PREFIX}${group.id}` ) )
            .map( id => JSON.parse( getSlowChange( id ).value ).group );
    }

    function createNewGroupRow( group ) {
        return createPendingRow( group, `${EDIT_PREFIX}${group.id}`, 'Adding in ', 'Don\u2019t add' );
    }

    function createGroupRow( group ) {
        if ( getSlowChange( `${DELETE_PREFIX}${group.id}` ) ) {
            return createPendingRow( group, `${DELETE_PREFIX}${group.id}`, 'Deleting in ', 'Keep' );
        }
        if ( getSlowChange( `${EDIT_PREFIX}${group.id}` ) ) {
            return createPendingRow( group, `${EDIT_PREFIX}${group.id}`, 'Changes apply in ', 'Keep as it is' );
        }
        const edit = createButton( { label: 'Edit', ariaLabel: `Edit ${group.name}`, onClick: () => editor.open( group ) } );
        const remove = createButton( {
            ariaLabel: `Delete ${group.name}`, children: [ createIcon( 'trash' ) ], onClick: () => askToDelete( group )
        } );
        remove.classList.add( 'quiet', 'icon-only' );
        return createRow( group.id, [ createSiteText( group.name, describeGroup( group ) ), createBalance( group ), edit, remove ] );
    }

    function moveFocus() {
        const { key, name } = focusAfterLoad;
        focusAfterLoad = null;
        const row = [ ...list.children ].find( ( { dataset } ) => dataset.key === key );
        const target = row && [ ...row.querySelectorAll( 'button' ) ].find( button => button.getAttribute( 'aria-label' ) === name );
        ( target || row?.querySelector( 'button' ) || newGroup ).focus();
    }

    async function load() {
        const [ saved, answer ] = await Promise.all( [ readGroups(), requestFromWorker( { type: 'getEarnedBalances' } ) ] );
        if ( signal.aborted ) return;
        groups = saved;
        balances = answer.balances || {};
        debts = answer.debts || {};
        counts.clear();
        for ( const id of getPendingIds() ) {
            if ( id.startsWith( DELETE_PREFIX ) && !groups.some( group => id === `${DELETE_PREFIX}${group.id}` ) ) cancelSlowChange( id );
        }
        const rows = [ ...groups.map( createGroupRow ), ...findWaitingNewGroups().map( createNewGroupRow ) ];
        replaceRows( list, rows.length > 0 ? rows : [ createEmptyRow(
            'No groups yet.'
        ) ] );
        if ( focusAfterLoad ) moveFocus();
    }

    const refresh = createRefresher( () => load().catch( error => {
        console.error( 'Main page: Error loading earned time groups:', error );
        listProblem.show( 'Couldn\u2019t load your groups. Reload this page to try again.' );
    } ) );

    function showPending() {
        const pending = getPendingIds();
        const isSame = pending.length === counts.size && pending.every( id => counts.has( id ) );
        if ( !isSame ) refresh();
        else for ( const [ id, count ] of counts ) count.textContent = getSlowChange( id ).remaining;
    }

    const newGroup = createButton( { label: 'New group', onClick: () => editor.open( null ) } );
    const editor = createEditor( {
        onSave: saveGroup,
        onCancel( editing ) {
            editor.close();
            const row = editing?.previous && [ ...list.children ].find( ( { dataset } ) => dataset.key === editing.id );
            ( row?.querySelector( 'button' ) || newGroup ).focus();
        }
    } );
    const element = createSection( {
        title: LABELS.feature,
        description: `Time on ${LABELS.earnSites} pays for time on ${LABELS.spendSites}.`,
        action: newGroup,
        children: [ list, listProblem.element, editor.element ]
    } );
    watchSlowChanges( showPending, signal );
    return { element, refresh };
}
