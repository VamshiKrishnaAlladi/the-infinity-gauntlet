import '../../utils/site-rules.js';
import { createButton } from '../../ui/controls.js';
import { createElement, createIcon } from '../../ui/elements.js';
import {
    createEmptyRow, createField, createProblemLine, createRefresher, createRow, createSection, createSiteMark,
    createTextBlock, replaceRows
} from '../../ui/page-parts.js';
import { getSiteInitial } from '../../utils/page-context.js';
import { watchStorage } from '../../utils/settings-store.js';
import { cancelSlowChange, getSlowChange, getSlowChangeIds, startSlowChange, watchSlowChanges } from '../../utils/slow-changes.js';
import { requestFromWorker } from '../worker-request.js';
import { ALLOWANCES_KEY, createClock, createEndButton, getAllowances } from './allowances.js';
import { getEntryTitle, hasEntry, toEntry } from './entries.js';
import { createWaitSetting } from './wait-setting.js';
import { WEAKENING_SECONDS } from './weakening.js';

const siteRules = globalThis.InfinityGauntletSiteRules;
const SCOPES = [
    { value: 'site', label: 'Whole site', tag: 'Whole site' },
    { value: 'section', label: 'This section', tag: 'One section' },
    { value: 'page', label: 'Only this page', tag: 'One page' }
];
const REMOVAL_PREFIX = 'remove:';

function createAddForm( { problem, onAdd } ) {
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
        address.input.setAttribute( 'aria-invalid', String( !isAdded ) );
        if ( isAdded ) address.input.value = '';
        address.input.focus();
    } );
    address.input.addEventListener( 'input', () => {
        address.input.setAttribute( 'aria-invalid', 'false' );
        problem.clear();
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
        return createRow( entry, [ createTextBlock( title, [ 'Removing in ', count, ' s' ] ), keep ] );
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
        const text = createTextBlock( title, status );
        text.querySelector( 'h3' ).title = title;

        return createRow( entry, [
            createSiteMark( getSiteInitial( siteRules.getEntryHostname( entry.trim() ) || title ) ),
            text,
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
        const isAdded = await addProblem.guard(
            () => requestFromWorker( { type: 'addUrl', url: entry } ), 'Couldn\u2019t block it.'
        );
        if ( !isAdded ) return false;
        announce( `${title} blocked.` );
        await refresh();
        return true;
    }

    const element = createSection( {
        title: 'Blocked sites',
        children: [ createAddForm( { problem: addProblem, onAdd: addEntry } ), addProblem.element, list, listProblem.element ]
    } );
    watchSlowChanges( showRemovals, signal );
    return { element, refresh };
}

export async function mountPage( container, { signal, announce } ) {
    const blockedSites = createBlockedSites( { signal, announce } );
    const waitSetting = createWaitSetting( { signal, announce } );
    watchStorage( {
        areas: [ 'sync', 'local' ],
        isRelevant: key => key === 'blockedUrls' || key === ALLOWANCES_KEY,
        onChange: blockedSites.refresh,
        signal
    } );
    await Promise.all( [ blockedSites.refresh(), waitSetting.load() ] );
    container.append( blockedSites.element, waitSetting.element );
}
