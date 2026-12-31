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
        `1 : ${earnedTime.formatRateFactor( group )}`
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

function createRowProblem( id ) {
    const element = createElement( 'p', { className: 'error', attributes: { id, role: 'alert' } } );
    element.hidden = true;
    return {
        element,
        show( text ) {
            element.replaceChildren( createIcon( 'alert' ), createElement( 'span', { children: [ text ] } ) );
            element.hidden = false;
        },
        clear() {
            element.hidden = true;
            element.replaceChildren();
        }
    };
}

// One field per site, so a mistake can be shown on its own row.
function createSiteList( { role, label, singular, placeholder } ) {
    const rows = createElement( 'div', { className: 'site-rows' } );
    const add = createButton( {
        ariaLabel: `Add ${singular}`, children: [ createIcon( 'plus' ) ], onClick: () => addRow( '' ).input.focus()
    } );
    add.classList.add( 'quiet', 'icon-only' );
    const element = createElement( 'fieldset', { className: 'site-list', children: [
        createElement( 'legend', { className: 'lbl', children: [ label ] } ), rows, add
    ] } );
    const entries = new Map();
    let count = 0;

    function addRow( value ) {
        count += 1;
        const problem = createRowProblem( `${role}-site-problem-${count}` );
        const input = createElement( 'input', {
            className: 'field',
            attributes: {
                type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder,
                'aria-label': singular, 'aria-describedby': problem.element.id
            }
        } );
        input.value = value;
        const remove = createButton( { children: [ createIcon( 'close' ) ], onClick: () => removeRow( row ) } );
        remove.classList.add( 'quiet', 'icon-only' );
        const nameRemove = () => remove.setAttribute( 'aria-label', `Remove ${input.value.trim() || singular}` );
        input.addEventListener( 'input', nameRemove );
        nameRemove();
        const row = createElement( 'div', { className: 'site-row', children: [ input, remove, problem.element ] } );
        entries.set( row, { input, problem } );
        rows.append( row );
        return { input };
    }

    function removeRow( row ) {
        const next = row.nextElementSibling || row.previousElementSibling;
        row.remove();
        entries.delete( row );
        ( next ? entries.get( next ).input : addRow( '' ).input ).focus();
    }

    function set( sites ) {
        rows.replaceChildren();
        entries.clear();
        for ( const site of sites.length > 0 ? sites : [ '' ] ) addRow( site );
    }

    // The sites to save, or the row that isn't an address. Empty rows are skipped.
    function read() {
        const sites = [];
        for ( const { input } of entries.values() ) {
            const text = input.value.trim();
            if ( !text ) continue;
            const entry = toEntry( text, 'section' );
            if ( !entry ) return { input, text: `\u201c${text}\u201d isn\u2019t an address.` };
            if ( !sites.some( existing => existing.toLowerCase() === entry.toLowerCase() ) ) sites.push( entry );
        }
        return { sites };
    }

    function findInput( entry ) {
        return [ ...entries.values() ].find( ( { input } ) => toEntry( input.value.trim(), 'section' ) === entry )?.input || null;
    }

    function showProblem( input, text ) {
        for ( const { input: other, problem } of entries.values() ) {
            if ( other === input ) problem.show( text );
            else problem.clear();
        }
    }

    function clearProblems() {
        for ( const { problem } of entries.values() ) problem.clear();
    }

    return { element, set, read, findInput, showProblem, clearProblems, has: input => element.contains( input ) };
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

function createRateField() {
    const [ lowest, highest ] = earnedTime.RATE_FACTOR_LIMITS;
    const shown = createElement( 'b', { className: 'num' } );
    const input = createElement( 'input', {
        className: 'field rate',
        attributes: {
            id: 'group-rate', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false',
            'aria-label': 'Minutes to spend per minute earned', 'aria-describedby': 'group-rate-hint group-problem'
        }
    } );
    const hint = createElement( 'span', { className: 'small muted', attributes: { id: 'group-rate-hint' }, children: [ 'min to spend per min earned' ] } );
    const change = createButton( { label: 'Change', variant: 'quiet', ariaLabel: 'Change rate', onClick: () => edit() } );
    const element = createElement( 'div', { className: 'inline-field rate-field', children: [
        createElement( 'span', { className: 'small muted', children: [ 'Rate' ] } ),
        createElement( 'span', { className: 'num', children: [ '1 :' ] } ),
        shown, input, hint, change
    ] } );
    let saved = null;

    function show( isEditing ) {
        shown.hidden = isEditing;
        change.hidden = isEditing;
        input.hidden = !isEditing;
        hint.hidden = !isEditing;
    }

    function edit() {
        show( true );
        input.focus();
        input.select();
    }

    function set( group ) {
        saved = { earnMinutes: group.earnMinutes, spendMinutes: group.spendMinutes };
        shown.textContent = earnedTime.formatRateFactor( saved );
        input.value = shown.textContent;
        show( false );
    }

    // An untouched rate keeps its exact minutes, so a group saved with another ratio doesn't change.
    function read() {
        if ( input.hidden || input.value.trim() === shown.textContent ) return { rate: saved };
        const rate = earnedTime.parseRateFactor( input.value );
        return rate ? { rate } : { input, text: `Enter a number from ${lowest} to ${highest}, such as 0.5.` };
    }

    return { element, input, set, read, edit };
}

function createEditor( { onSave, onCancel } ) {
    const problem = createProblemLine( 'group-problem' );
    const prompt = createChoicePrompt( 'Sites on the block list' );
    const name = createField( { id: 'group-name', label: 'Group name', attributes: { autocomplete: 'off', maxlength: '60' } } );
    const siteLists = {
        earn: createSiteList( { role: 'earn', label: LABELS.earnSites, singular: LABELS.earnSite, placeholder: 'linkedin.com/learning' } ),
        spend: createSiteList( { role: 'spend', label: LABELS.spendSites, singular: LABELS.spendSite, placeholder: 'youtube.com' } )
    };
    const rate = createRateField();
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
            createElement( 'div', { className: 'site-fields', children: [ siteLists.earn.element, siteLists.spend.element ] } ),
            rate.element,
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

    function showProblem( input, text ) {
        const list = Object.values( siteLists ).find( siteList => siteList.has( input ) );
        if ( list ) list.showProblem( input, text );
        else problem.show( text );
        markInvalid( input );
    }

    function clearProblems() {
        problem.clear();
        for ( const siteList of Object.values( siteLists ) ) siteList.clearProblems();
        markInvalid( null );
    }

    function readNumbers() {
        const { rate: minutes, ...rateProblem } = rate.read();
        if ( !minutes ) return rateProblem;
        const values = { ...minutes };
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
        const earn = siteLists.earn.read();
        if ( !earn.sites ) return earn;
        const spend = siteLists.spend.read();
        if ( !spend.sites ) return spend;
        const { values, ...numberProblem } = readNumbers();
        if ( !values ) return numberProblem;
        return { group: earnedTime.normalizeGroup( {
            id: editing.id, name: name.input.value, earnSites: earn.sites, spendSites: spend.sites, ...values
        } ) };
    }

    form.addEventListener( 'submit', async event => {
        event.preventDefault();
        const draft = readDraft();
        if ( !draft.group ) {
            showProblem( draft.input, draft.text );
            return;
        }
        prompt.hide();
        showFailure( await onSave( draft.group, editing.previous ) );
    } );
    form.addEventListener( 'input', () => {
        clearProblems();
        prompt.hide();
    } );

    function showFailure( failure ) {
        if ( !failure ) return;
        const input = failure.role && siteLists[ failure.role ].findInput( failure.entry );
        if ( input ) showProblem( input, failure.text );
        else {
            problem.show( failure.text );
            markInvalid( null );
        }
    }

    function open( group ) {
        const values = group || { ...earnedTime.DEFAULTS, name: '', earnSites: [], spendSites: [] };
        editing = { id: group?.id || createGroupId(), previous: group || null };
        heading.textContent = group ? `Edit ${group.name}` : 'New group';
        name.input.value = values.name;
        siteLists.earn.set( values.earnSites );
        siteLists.spend.set( values.spendSites );
        rate.set( values );
        for ( const { name: field } of NUMBER_FIELDS ) numbers[ field ].value = String( values[ field ] );
        more.open = false;
        clearProblems();
        prompt.hide();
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
    const resetBadge = createButton( {
        label: 'Reset position',
        variant: 'quiet',
        ariaLabel: 'Reset the on-page badge position',
        async onClick() {
            const isReset = await listProblem.guard(
                () => chrome.storage.local.remove( earnedTime.INDICATOR_POSITIONS_KEY ), 'Couldn\u2019t reset the badge.'
            );
            if ( isReset ) announce( 'The badge is back in the bottom-left corner on every site.' );
        }
    } );
    const element = createSection( {
        title: LABELS.feature,
        description: `Time on ${LABELS.earnSites} pays for time on ${LABELS.spendSites}.`,
        action: newGroup,
        children: [
            list, listProblem.element, editor.element,
            createElement( 'div', { className: 'inline-field', children: [
                createElement( 'span', { className: 'small muted', children: [ 'On-page badge' ] } ), resetBadge
            ] } )
        ]
    } );
    watchSlowChanges( showPending, signal );
    return { element, refresh };
}
