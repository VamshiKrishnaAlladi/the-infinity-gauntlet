import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createButton } from '../../ui/controls.js';
import { askInDialog } from '../../ui/dialog.js';
import { createPendingChip, formatCountdown } from '../../ui/pending-chip.js';
import { createElement, createIcon } from '../../ui/elements.js';
import {
    createEmptyRow, createField, createProblemLine, createRefresher, createRow, createSection, createSiteMark,
    createSiteText, replaceRows
} from '../../ui/page-parts.js';
import { getSiteInitial } from '../../utils/page-context.js';
import { readSettings, watchStorage } from '../../utils/settings-store.js';
import { cancelSlowChange, getSlowChange, getSlowChangeIds, startSlowChange, watchSlowChanges } from '../../utils/slow-changes.js';
import { requestFromWorker } from '../worker-request.js';
import { ALLOWANCES_KEY, createClock, createEndButton, getAllowances } from './allowances.js';
import { createChoicePrompt } from './choice-prompt.js';
import { createEarnedTimeSection, EARNED_TIME_KEYS } from './earned-time.js';
import { getEntryTitle, hasEntry, toEntry } from './entries.js';
import { createWaitSetting } from './wait-setting.js';
import { WEAKENING_SECONDS } from './weakening.js';

const siteRules = globalThis.InfinityGauntletSiteRules;
const earnedTime = globalThis.InfinityGauntletEarnedTime;
const { LABELS } = earnedTime;
const SCOPES = [
    { value: 'site', label: 'Whole site', tag: 'Whole site' },
    { value: 'section', label: 'This section', tag: 'One section' },
    { value: 'page', label: 'Only this page', tag: 'One page' }
];
const REMOVAL_PREFIX = 'remove:';
// Not an address, so no entry can share the new site card's key.
const NEW_SITE_KEY = ':new-site';

// A card at the top of the list for a new entry. Add or Enter blocks it; × or Escape closes it.
function createAddCard( { onSubmit, onClose } ) {
    const problem = createProblemLine( 'site-address-problem' );
    const prompt = createChoicePrompt( 'Site in an earned time group' );
    const address = createField( {
        id: 'site-address',
        label: 'Site or page address',
        attributes: {
            placeholder: 'example.com', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
            'aria-describedby': 'site-address-problem'
        }
    } );
    address.element.className = 'grow';
    const scope = createScopeSelect( 'block-scope', 'site' );
    scope.removeAttribute( 'aria-label' );
    const close = createButton( { ariaLabel: 'Close new site', variant: 'quiet icon-only', children: [ createIcon( 'close' ) ], onClick: onClose } );
    close.title = 'Close';
    const form = createElement( 'form', {
        className: 'editor',
        attributes: { novalidate: '', 'aria-label': 'New blocked site' },
        children: [
            createElement( 'div', { className: 'editor-top', children: [
                createElement( 'span', { className: 'card-title', children: [ 'New blocked site' ] } ), close
            ] } ),
            createElement( 'div', {
                className: 'formline',
                children: [
                    address.element,
                    createElement( 'div', {
                        className: 'scope',
                        children: [
                            createElement( 'label', { className: 'lbl', attributes: { for: 'block-scope' }, children: [ 'Block' ] } ),
                            scope
                        ]
                    } )
                ]
            } ),
            problem.element,
            prompt.element,
            createElement( 'div', { className: 'editor-foot', children: [
                createElement( 'button', { className: 'btn primary', attributes: { type: 'submit' }, children: [ 'Add' ] } )
            ] } )
        ]
    } );
    const element = createRow( NEW_SITE_KEY, [ form ] );
    element.classList.add( 'site-card' );

    form.addEventListener( 'submit', event => {
        event.preventDefault();
        onSubmit();
    } );
    form.addEventListener( 'input', () => {
        address.input.setAttribute( 'aria-invalid', 'false' );
        problem.clear();
        prompt.hide();
    } );
    element.addEventListener( 'keydown', event => {
        if ( event.key !== 'Escape' || !prompt.element.hidden ) return;
        event.preventDefault();
        onClose();
    } );

    return {
        element, problem, prompt,
        input: address.input,
        readAddress: () => address.input.value,
        readScope: () => scope.value,
        // Only a typed address counts: a scope picked on its own has nothing to keep.
        hasInput: () => address.input.value.trim() !== '',
        markInvalid: isInvalid => address.input.setAttribute( 'aria-invalid', String( isInvalid ) ),
        reset() {
            address.input.value = '';
            scope.value = 'site';
            address.input.setAttribute( 'aria-invalid', 'false' );
            problem.clear();
            prompt.hide();
        }
    };
}

function getRemovalId( entry ) {
    return `${REMOVAL_PREFIX}${entry}`;
}

function getPendingRemovals() {
    return getSlowChangeIds().filter( id => id.startsWith( REMOVAL_PREFIX ) );
}

// The text an entry is edited as. A page keeps its scheme, so leaving it as it was changes nothing.
function getEditText( entry ) {
    const trimmed = entry.trim();
    return siteRules.getEntryScope( trimmed ) === 'page' ? trimmed.replace( /^page:/i, '' ) : getEntryTitle( trimmed );
}

function createScopeSelect( id, selected ) {
    const select = createElement( 'select', {
        className: 'field',
        attributes: { ...( id && { id } ), 'aria-label': 'Block' },
        children: SCOPES.map( ( { value, label } ) => createElement( 'option', { attributes: { value }, children: [ label ] } ) )
    } );
    select.value = selected;
    return select;
}

function createBlockedSites( { signal, announce } ) {
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Blocked sites' } } );
    const listProblem = createProblemLine();
    const card = createAddCard( { onSubmit: submitCard, onClose: () => closeCard() } );
    const addSite = createButton( { children: [ createIcon( 'plus' ), 'Add site' ], variant: 'add-item', onClick: openCard } );
    let isAdding = false;
    let entries = [];
    let allowances = [];
    let countdowns = new AbortController();
    let focusAfterLoad = null;
    let editing = null;
    const counts = new Map();
    signal.addEventListener( 'abort', () => countdowns.abort(), { once: true } );

    function isSameEntry( entry, otherEntry ) {
        return entry.trim().toLowerCase() === otherEntry.trim().toLowerCase();
    }

    async function removeEntry( entry, title ) {
        const isRemoved = await listProblem.guard(
            () => requestFromWorker( { type: 'removeUrl', url: entry } ), 'Couldn\u2019t remove it.'
        );
        if ( isRemoved ) announce( `${title} is no longer blocked.` );
    }

    // `replacedBy` is the entry an edit put in its place, which is blocked already.
    function startRemoval( entry, title, replacedBy ) {
        startSlowChange( getRemovalId( entry ), {
            seconds: WEAKENING_SECONDS, value: replacedBy, apply: () => removeEntry( entry, title )
        } );
    }

    function createPendingRow( entry, title ) {
        const change = getSlowChange( getRemovalId( entry ) );
        const count = createElement( 'span', { className: 'num', children: [ formatCountdown( change.remaining ) ] } );
        counts.set( getRemovalId( entry ), count );
        const chip = createPendingChip( {
            keepLabel: 'Keep blocked',
            keepName: `Keep ${title} blocked`,
            onKeep() {
                focusAfterLoad = { key: entry };
                cancelSlowChange( getRemovalId( entry ) );
            }
        } );
        chip.show( change.value
            ? [ 'Changed to ', createElement( 'b', { children: [ getEntryTitle( change.value ) ] } ), ' \u00b7 removing in ', count ]
            : [ 'Removing in ', count ] );
        return createRow( entry, [
            createSiteMark( getSiteInitial( siteRules.getEntryHostname( entry.trim() ) || title ) ),
            createSiteText( title ),
            chip.element
        ] );
    }

    function createEntryRow( entry ) {
        if ( editing?.entry === entry ) return editing.row;
        const title = getEntryTitle( entry );
        if ( getSlowChange( getRemovalId( entry ) ) ) return createPendingRow( entry, title );

        const allowance = allowances.find( candidate => isSameEntry( candidate.entry, entry ) );
        const status = allowance && [
            'Allowed for ', createClock( allowance, { signal: countdowns.signal, onEnded: refresh } ), ' more'
        ];
        const edit = createElement( 'button', {
            className: 'entry-edit',
            attributes: { type: 'button', 'aria-label': `Edit ${title}`, title: 'Click to edit' },
            children: [ createSiteText( title, status ) ]
        } );
        edit.addEventListener( 'click', () => {
            startEdit( entry ).catch( error => console.error( 'Main page: Error opening a blocked site:', error ) );
        } );
        const remove = createButton( {
            ariaLabel: `Remove ${title}`,
            children: [ createIcon( 'trash' ) ],
            onClick() {
                focusAfterLoad = { key: entry };
                startRemoval( entry, title );
                announce( `${title} will be removed in ${WEAKENING_SECONDS} seconds.` );
            }
        } );
        remove.classList.add( 'quiet', 'icon-only' );
        const scope = SCOPES.find( ( { value } ) => value === siteRules.getEntryScope( entry.trim() ) );

        return createRow( entry, [
            createSiteMark( getSiteInitial( siteRules.getEntryHostname( entry.trim() ) || title ) ),
            edit,
            createElement( 'span', { className: 'tag', children: [ scope.tag ] } ),
            ...( allowance ? [ createEndButton( title, allowance, { problem: listProblem, announce, onEnded: refresh } ) ] : [] ),
            remove
        ] );
    }

    // ---------- editing an entry in place ----------

    // Enter or leaving the row saves, and Escape puts the entry back as it was.
    function createEditRow( entry ) {
        const title = getEntryTitle( entry );
        const problem = createProblemLine( 'entry-edit-problem' );
        const prompt = createChoicePrompt( 'Site in an earned time group' );
        const input = createElement( 'input', {
            className: 'field grow',
            attributes: {
                type: 'text', 'aria-label': `Edit ${title}`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
                'aria-describedby': 'entry-edit-problem'
            }
        } );
        input.value = getEditText( entry );
        const scope = createScopeSelect( null, siteRules.getEntryScope( entry.trim() ) );
        const form = createElement( 'form', {
            className: 'entry-form', attributes: { novalidate: '', 'aria-label': `Edit ${title}` }, children: [ input, scope ]
        } );
        const row = createRow( entry, [
            createSiteMark( getSiteInitial( siteRules.getEntryHostname( entry.trim() ) || title ) ),
            createElement( 'div', { className: 'grow entry-editing', children: [ form, problem.element, prompt.element ] } )
        ] );
        row.classList.add( 'editing' );

        form.addEventListener( 'submit', event => {
            event.preventDefault();
            saveEdit();
        } );
        form.addEventListener( 'input', () => {
            input.setAttribute( 'aria-invalid', 'false' );
            problem.clear();
            prompt.hide();
        } );
        row.addEventListener( 'keydown', event => {
            if ( event.key !== 'Escape' ) return;
            event.preventDefault();
            stopEdit( { isFocused: true, isCancelled: true } );
        } );
        row.addEventListener( 'focusout', event => {
            if ( !row.contains( event.relatedTarget ) ) saveEdit();
        } );
        return { entry, title, row, input, scope, problem, prompt, isBusy: false, isCancelled: false };
    }

    // A new site with an address typed asks before it is left for an entry.
    async function startEdit( entry ) {
        if ( isAdding && !await closeCard() ) return;
        if ( editing ) stopEdit();
        editing = createEditRow( entry );
        render();
        editing.input.focus();
        editing.input.select();
    }

    // Moving on to another entry still saves this one; only Escape or keeping a group site drops it.
    function stopEdit( { isFocused = false, isCancelled = false } = {} ) {
        if ( !editing ) return;
        const { entry, title, row } = editing;
        const hadFocus = row.contains( document.activeElement );
        editing.isCancelled = isCancelled;
        editing = null;
        if ( isFocused || hadFocus ) focusAfterLoad = { key: entry, name: `Edit ${title}` };
        render();
    }

    // An edit removes the old entry and adds the new one: adding is at once, removing waits like any removal.
    async function saveEdit() {
        const edit = editing;
        if ( !edit || edit.isBusy || !edit.prompt.element.hidden ) return;
        const entry = toEntry( edit.input.value, edit.scope.value );
        if ( entry && isSameEntry( entry, edit.entry ) ) {
            stopEdit();
            return;
        }
        const problemText = describeProblem( entry, edit.entry );
        if ( problemText ) {
            edit.problem.show( problemText );
            edit.input.setAttribute( 'aria-invalid', 'true' );
            return;
        }
        const title = getEntryTitle( entry );
        const sameSites = await findGroupSites( entry );
        if ( edit.isCancelled ) return;
        if ( sameSites.length > 0 ) {
            // The question needs the row, so an edit that was left for another entry is dropped.
            if ( editing !== edit ) return;
            askAboutGroups( edit.prompt, title, sameSites, {
                onBlock: () => replaceEntry( edit, entry, true ),
                onKeep() {
                    announce( `${title} is not blocked. ${edit.title} stays blocked.` );
                    stopEdit( { isFocused: true, isCancelled: true } );
                }
            } );
            return;
        }
        await replaceEntry( edit, entry, false );
    }

    async function replaceEntry( edit, entry, replaceGroupSites ) {
        edit.isBusy = true;
        const title = getEntryTitle( entry );
        const isAdded = await edit.problem.guard(
            () => requestFromWorker( { type: 'addUrl', url: entry, replaceGroupSites } ), 'Couldn\u2019t block it.'
        );
        edit.isBusy = false;
        if ( !isAdded || edit.isCancelled ) return;
        startRemoval( edit.entry, edit.title, entry );
        announce( `${title} blocked. ${edit.title} will be removed in ${WEAKENING_SECONDS} seconds.` );
        if ( edit.row.contains( document.activeElement ) ) focusAfterLoad = { key: edit.entry };
        if ( editing === edit ) editing = null;
        await refresh();
    }

    // ---------- the list ----------

    function moveFocus() {
        const { key, name } = focusAfterLoad;
        focusAfterLoad = null;
        const row = [ ...list.children ].find( ( { dataset } ) => dataset.key === key );
        const named = name && [ ...row?.querySelectorAll( 'button' ) || [] ].find( button => button.getAttribute( 'aria-label' ) === name );
        ( named || row?.querySelector( 'button:last-of-type' ) )?.focus();
    }

    function showRemovals() {
        const pending = getPendingRemovals();
        const isSame = pending.length === counts.size && pending.every( id => counts.has( id ) );
        if ( !isSame ) refresh();
        else for ( const [ id, count ] of counts ) count.textContent = formatCountdown( getSlowChange( id ).remaining );
    }

    function render() {
        countdowns.abort();
        countdowns = new AbortController();
        counts.clear();
        const rows = [ ...( isAdding ? [ card.element ] : [] ), ...entries.map( createEntryRow ).reverse() ];
        replaceRows( list, rows.length > 0 ? rows : [ createEmptyRow( 'Nothing is blocked yet.' ) ] );
        if ( focusAfterLoad !== null ) moveFocus();
    }

    async function load() {
        const [ { urls }, latestAllowances ] = await Promise.all( [
            requestFromWorker( { type: 'getBlockedUrls' } ), getAllowances()
        ] );
        if ( signal.aborted ) return;

        entries = urls.filter( entry => typeof entry === 'string' );
        allowances = latestAllowances;
        if ( editing && !entries.includes( editing.entry ) ) editing = null;
        for ( const id of getPendingRemovals() ) {
            if ( !entries.some( entry => getRemovalId( entry ) === id ) ) cancelSlowChange( id );
        }
        render();
    }

    const refresh = createRefresher( () => load().catch( error => {
        console.error( 'Main page: Error loading blocked sites:', error );
        listProblem.show( 'Couldn\u2019t load your blocked sites. Reload this page to try again.' );
    } ) );

    // `replacing` is an entry being edited, which doesn't count as the same entry.
    function describeProblem( entry, replacing ) {
        if ( !entry ) return 'Enter an address such as example.com.';
        const others = replacing ? entries.filter( other => !isSameEntry( other, replacing ) ) : entries;
        if ( hasEntry( others, entry ) ) return `${getEntryTitle( entry )} is already blocked.`;
        return null;
    }

    async function findGroupSites( entry ) {
        const groups = earnedTime.readGroups( await readSettings( { [ earnedTime.GROUPS_KEY ]: undefined } ) );
        return earnedTime.findSameSites( entry, groups );
    }

    // ---------- adding an entry ----------

    function openCard() {
        if ( !isAdding ) {
            if ( editing ) stopEdit();
            isAdding = true;
            card.reset();
            render();
        }
        card.input.focus();
        card.element.scrollIntoView?.( { block: 'nearest' } );
    }

    function finishCard() {
        const hadFocus = card.element.contains( document.activeElement ) || document.activeElement === document.body;
        isAdding = false;
        render();
        if ( hadFocus ) addSite.focus();
    }

    // Resolves to whether the card closed. One with an address typed asks first, and Add carries on only once it is blocked.
    async function closeCard() {
        if ( !isAdding ) return true;
        if ( card.hasInput() && !await mayLeaveCard() ) return false;
        if ( isAdding ) finishCard();
        return true;
    }

    async function mayLeaveCard() {
        const choice = await askInDialog( {
            title: 'Unsaved changes',
            text: `\u201c${card.readAddress().trim()}\u201d isn\u2019t blocked yet.`,
            choices: [
                { value: 'cancel', label: 'Cancel' },
                { value: 'discard', label: 'Discard' },
                { value: 'add', label: 'Add', variant: 'primary' }
            ],
            focusValue: 'add'
        } );
        if ( choice === 'add' ) return addFromCard();
        return choice === 'discard';
    }

    async function submitCard() {
        if ( await addFromCard() ) finishCard();
    }

    // Resolves to whether the entry was blocked. A problem, or the question about a group site, keeps the card open.
    async function addFromCard() {
        if ( !card.prompt.element.hidden ) return false;
        const entry = toEntry( card.readAddress(), card.readScope() );
        const problemText = describeProblem( entry );
        if ( problemText ) {
            card.problem.show( problemText );
            card.markInvalid( true );
            card.input.focus();
            return false;
        }
        const title = getEntryTitle( entry );
        const sameSites = await findGroupSites( entry );
        if ( sameSites.length > 0 ) {
            askAboutGroups( card.prompt, title, sameSites, {
                async onBlock() {
                    if ( await block( entry, title, true ) ) finishCard();
                    else card.input.focus();
                },
                onKeep() {
                    announce( `${title} is not blocked.` );
                    card.input.focus();
                }
            } );
            return false;
        }
        const isAdded = await block( entry, title, false );
        if ( !isAdded ) card.input.focus();
        return isAdded;
    }

    async function block( entry, title, replaceGroupSites ) {
        const isAdded = await card.problem.guard(
            () => requestFromWorker( { type: 'addUrl', url: entry, replaceGroupSites } ), 'Couldn\u2019t block it.'
        );
        if ( !isAdded ) return false;
        announce( `${title} blocked.` );
        await refresh();
        return true;
    }

    // The same rule can't be a hard block and a group site, so the person picks one.
    function askAboutGroups( prompt, title, sameSites, { onBlock, onKeep } ) {
        const roles = [ ...new Set( sameSites.map( site => site.role ) ) ];
        const groupNames = [ ...new Set( sameSites.map( site => site.group.name ) ) ].join( ' and ' );
        const role = roles.length === 1 ? roles[ 0 ] : null;
        const label = role === 'earn' ? `an ${LABELS.earnSite}` : `a ${LABELS.spendSite}`;
        prompt.ask(
            `${title} is ${role ? label : `an ${LABELS.earnSite} or ${LABELS.spendSite}`} in ${groupNames}. ` +
                `Hard-block it and take it out of ${groupNames}, or keep it as it is?`,
            [
                { label: 'Hard-block it', isPrimary: true, onSelect: onBlock },
                { label: role ? `Keep it ${label}` : 'Keep it in its groups', onSelect: onKeep }
            ]
        );
    }

    const element = createSection( {
        title: 'Blocked sites',
        action: addSite,
        children: [ list, listProblem.element ]
    } );
    watchSlowChanges( showRemovals, signal );
    return { element, refresh };
}

export async function mountPage( container, { signal, announce } ) {
    const blockedSites = createBlockedSites( { signal, announce } );
    const earnedTime = createEarnedTimeSection( { signal, announce } );
    const waitSetting = createWaitSetting( { signal, announce } );
    watchStorage( {
        areas: [ 'sync', 'local' ],
        isRelevant: key => key === 'blockedUrls' || key === ALLOWANCES_KEY,
        onChange: blockedSites.refresh,
        signal
    } );
    watchStorage( {
        areas: [ 'sync', 'local' ],
        isRelevant: key => EARNED_TIME_KEYS.includes( key ),
        onChange: earnedTime.refresh,
        signal
    } );
    await Promise.all( [ blockedSites.refresh(), earnedTime.refresh(), waitSetting.load() ] );
    container.append( blockedSites.element, earnedTime.element, waitSetting.element );
}
