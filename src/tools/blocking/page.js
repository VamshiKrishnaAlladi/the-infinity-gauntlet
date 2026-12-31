import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createButton } from '../../ui/controls.js';
import { createElement, createIcon } from '../../ui/elements.js';
import {
    createColumns, createEmptyRow, createField, createProblemLine, createRefresher, createRow, createSection, createSiteMark,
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

function createAddForm( { problem, onAdd, onEdit } ) {
    const address = createField( {
        id: 'site-address',
        label: 'Site or page address',
        attributes: {
            placeholder: 'example.com', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
            'aria-describedby': 'site-address-problem'
        }
    } );
    address.element.className = 'grow';
    const scope = createElement( 'select', {
        className: 'field',
        attributes: { id: 'block-scope' },
        children: SCOPES.map( ( { value, label } ) => createElement( 'option', { attributes: { value }, children: [ label ] } ) )
    } );
    const form = createElement( 'form', {
        className: 'formline',
        attributes: { novalidate: '' },
        children: [
            address.element,
            createElement( 'div', {
                className: 'scope',
                children: [
                    createElement( 'label', { className: 'lbl', attributes: { for: 'block-scope' }, children: [ 'Block' ] } ),
                    scope
                ]
            } ),
            createElement( 'button', { className: 'btn primary', attributes: { type: 'submit' }, children: [ 'Add' ] } )
        ]
    } );

    form.addEventListener( 'submit', async event => {
        event.preventDefault();
        const isAdded = await onAdd( address.input.value, scope.value );
        // Null means a question about the address is showing, and its answer decides.
        if ( isAdded === null ) return;
        address.input.setAttribute( 'aria-invalid', String( !isAdded ) );
        if ( isAdded ) address.input.value = '';
        address.input.focus();
    } );
    address.input.addEventListener( 'input', () => {
        address.input.setAttribute( 'aria-invalid', 'false' );
        problem.clear();
        onEdit();
    } );
    return form;
}

function getRemovalId( entry ) {
    return `${REMOVAL_PREFIX}${entry}`;
}

function getPendingRemovals() {
    return getSlowChangeIds().filter( id => id.startsWith( REMOVAL_PREFIX ) );
}

function createBlockedSites( { signal, announce } ) {
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Blocked sites' } } );
    const addProblem = createProblemLine( 'site-address-problem' );
    const groupPrompt = createChoicePrompt( 'Site in an earned time group' );
    const listProblem = createProblemLine();
    let entries = [];
    let countdowns = new AbortController();
    let entryToFocus = null;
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

    function createPendingRow( entry, title ) {
        const count = createElement( 'span', { className: 'num', children: [ getSlowChange( getRemovalId( entry ) ).remaining ] } );
        counts.set( getRemovalId( entry ), count );
        const keep = createButton( {
            label: 'Keep blocked',
            ariaLabel: `Keep ${title} blocked`,
            onClick() {
                entryToFocus = entry;
                cancelSlowChange( getRemovalId( entry ) );
            }
        } );
        return createRow( entry, [ createSiteText( title, [ 'Removing in ', count, ' s' ] ), keep ] );
    }

    function createEntryRow( entry, allowances ) {
        const title = getEntryTitle( entry );
        if ( getSlowChange( getRemovalId( entry ) ) ) return createPendingRow( entry, title );

        const allowance = allowances.find( candidate => isSameEntry( candidate.entry, entry ) );
        const status = allowance && [
            'Allowed for ', createClock( allowance, { signal: countdowns.signal, onEnded: refresh } ), ' more'
        ];
        const remove = createButton( {
            ariaLabel: `Remove ${title}`,
            children: [ createIcon( 'trash' ) ],
            onClick() {
                entryToFocus = entry;
                startSlowChange( getRemovalId( entry ), {
                    seconds: WEAKENING_SECONDS, apply: () => removeEntry( entry, title )
                } );
                announce( `${title} will be removed in ${WEAKENING_SECONDS} seconds.` );
            }
        } );
        remove.classList.add( 'quiet', 'icon-only' );
        const scope = SCOPES.find( ( { value } ) => value === siteRules.getEntryScope( entry.trim() ) );

        return createRow( entry, [
            createSiteMark( getSiteInitial( siteRules.getEntryHostname( entry.trim() ) || title ) ),
            createSiteText( title, status ),
            createElement( 'span', { className: 'tag', children: [ scope.tag ] } ),
            ...( allowance ? [ createEndButton( title, allowance, { problem: listProblem, announce, onEnded: refresh } ) ] : [] ),
            remove
        ] );
    }

    // Starting or stopping a removal swaps the button that was pressed for the one that undoes it.
    function moveFocus() {
        const row = [ ...list.children ].find( ( { dataset } ) => dataset.key === entryToFocus );
        entryToFocus = null;
        row?.querySelector( 'button:last-of-type' ).focus();
    }

    function showRemovals() {
        const pending = getPendingRemovals();
        const isSame = pending.length === counts.size && pending.every( id => counts.has( id ) );
        if ( !isSame ) refresh();
        else for ( const [ id, count ] of counts ) count.textContent = getSlowChange( id ).remaining;
    }

    async function load() {
        const [ { urls }, allowances ] = await Promise.all( [
            requestFromWorker( { type: 'getBlockedUrls' } ), getAllowances()
        ] );
        if ( signal.aborted ) return;

        entries = urls.filter( entry => typeof entry === 'string' );
        countdowns.abort();
        countdowns = new AbortController();
        counts.clear();
        for ( const id of getPendingRemovals() ) {
            if ( !entries.some( entry => getRemovalId( entry ) === id ) ) cancelSlowChange( id );
        }
        const rows = entries.map( entry => createEntryRow( entry, allowances ) ).reverse();
        replaceRows( list, rows.length > 0 ? rows : [ createEmptyRow( 'Nothing is blocked yet. Add a site above.' ) ] );
        if ( entryToFocus !== null ) moveFocus();
    }

    const refresh = createRefresher( () => load().catch( error => {
        console.error( 'Main page: Error loading blocked sites:', error );
        listProblem.show( 'Couldn\u2019t load your blocked sites. Reload this page to try again.' );
    } ) );

    async function addEntry( value, scope ) {
        const entry = toEntry( value, scope );
        if ( !entry ) {
            addProblem.show( 'Enter an address such as example.com.' );
            return false;
        }
        const title = getEntryTitle( entry );
        if ( hasEntry( entries, entry ) ) {
            addProblem.show( `${title} is already blocked.` );
            return false;
        }
        const groups = earnedTime.readGroups( await readSettings( { [ earnedTime.GROUPS_KEY ]: undefined } ) );
        const sameSites = earnedTime.findSameSites( entry, groups );
        if ( sameSites.length > 0 ) {
            askAboutGroups( entry, title, sameSites );
            return null;
        }
        return block( entry, title, false );
    }

    async function block( entry, title, replaceGroupSites ) {
        const isAdded = await addProblem.guard(
            () => requestFromWorker( { type: 'addUrl', url: entry, replaceGroupSites } ), 'Couldn\u2019t block it.'
        );
        if ( !isAdded ) return false;
        announce( `${title} blocked.` );
        await refresh();
        return true;
    }

    // The same rule can't be a hard block and a group site, so the person picks one.
    function askAboutGroups( entry, title, sameSites ) {
        const roles = [ ...new Set( sameSites.map( site => site.role ) ) ];
        const groupNames = [ ...new Set( sameSites.map( site => site.group.name ) ) ].join( ' and ' );
        const role = roles.length === 1 ? roles[ 0 ] : null;
        const label = role === 'earn' ? `an ${LABELS.earnSite}` : `a ${LABELS.spendSite}`;
        const address = document.getElementById( 'site-address' );
        groupPrompt.ask(
            `${title} is ${role ? label : `an ${LABELS.earnSite} or ${LABELS.spendSite}`} in ${groupNames}. ` +
                `Hard-block it and take it out of ${groupNames}, or keep it as it is?`,
            [
                {
                    label: 'Hard-block it',
                    isPrimary: true,
                    async onSelect() {
                        if ( await block( entry, title, true ) ) address.value = '';
                        address.focus();
                    }
                },
                {
                    label: role ? `Keep it ${label}` : 'Keep it in its groups',
                    onSelect() {
                        announce( `${title} is not blocked.` );
                        address.focus();
                    }
                }
            ]
        );
    }

    const element = createSection( {
        title: 'Blocked sites',
        children: [
            createAddForm( { problem: addProblem, onAdd: addEntry, onEdit: groupPrompt.hide } ),
            addProblem.element, groupPrompt.element, list, listProblem.element
        ]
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
    container.append( createColumns( [ blockedSites.element, earnedTime.element ], [ waitSetting.element ] ) );
}
