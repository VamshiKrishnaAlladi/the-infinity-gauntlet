import '../../utils/site-rules.js';
import '../../utils/ui-helpers.js';
import { createButton } from '../../ui/controls.js';
import { createElement, createIcon } from '../../ui/elements.js';
import {
    createEmptyRow, createField, createProblemLine, createRefresher, createRow, createSection, createSettingRow,
    createSiteMark, createTextBlock, replaceRows
} from '../../ui/page-parts.js';
import { getSiteInitial } from '../../utils/page-context.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';
import { requestFromWorker } from '../worker-request.js';
import { ALLOWANCES_KEY, createClock, createEndButton, getAllowances, getAllowedSite } from './allowances.js';
import { getEntryTitle, hasEntry, toEntry } from './entries.js';

const siteRules = globalThis.InfinityGauntletSiteRules;
const { formatDuration } = window.URLBlockerUI;
const SCOPES = [
    { value: 'site', label: 'Whole site', tag: 'Whole site' },
    { value: 'section', label: 'This section', tag: 'One section' },
    { value: 'page', label: 'Only this page', tag: 'One page' }
];
const DURATION_KEY = 'bypassDuration';
const DEFAULT_DURATION = 600;
const MIN_DURATION = 10;
const MAX_DURATION = 3600;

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

function describeAllowance( entry, allowance, clock ) {
    const site = getAllowedSite( allowance );
    const entryHostname = siteRules.getEntryHostname( entry );
    const isWholeEntry = !entryHostname || siteRules.matchesHostname( entryHostname, site );
    return [ isWholeEntry ? 'Allowed for ' : `${site} is allowed for `, clock, ' more' ];
}

function createBlockedSites( { signal, announce } ) {
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Blocked sites' } } );
    const addProblem = createProblemLine( 'site-address-problem' );
    const listProblem = createProblemLine();
    let entries = [];
    let countdowns = new AbortController();
    signal.addEventListener( 'abort', () => countdowns.abort(), { once: true } );

    function createEntryRow( entry, allowances ) {
        const title = getEntryTitle( entry );
        const matching = allowances.filter( ( { hostname } ) => siteRules.overlapsHostname( entry.trim(), hostname ) );
        const last = matching.at( -1 );
        const status = last && describeAllowance(
            entry.trim(), last, createClock( last, { signal: countdowns.signal, onEnded: refresh } )
        );
        const remove = createButton( {
            ariaLabel: `Remove ${title}`,
            children: [ createIcon( 'trash' ) ],
            async onClick() {
                const isRemoved = await listProblem.guard(
                    () => requestFromWorker( { type: 'removeUrl', url: entry } ), 'Couldn\u2019t remove it.'
                );
                if ( !isRemoved ) return;
                announce( `${title} is no longer blocked.` );
                refresh();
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
            ...( last ? [ createEndButton( title, matching, { problem: listProblem, announce, onEnded: refresh } ) ] : [] ),
            remove
        ] );
    }

    async function load() {
        const [ { urls }, allowances ] = await Promise.all( [
            requestFromWorker( { type: 'getBlockedUrls' } ), getAllowances()
        ] );
        if ( signal.aborted ) return;

        entries = urls.filter( entry => typeof entry === 'string' );
        countdowns.abort();
        countdowns = new AbortController();
        const rows = entries.map( entry => createEntryRow( entry, allowances ) ).reverse();
        replaceRows( list, rows.length > 0 ? rows : [ createEmptyRow( 'Nothing is blocked yet. Add a site above.' ) ] );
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
    return { element, refresh };
}

function createDurationSetting( signal ) {
    const problem = createProblemLine();
    const { input } = createField( {
        id: 'allowed-duration',
        label: '',
        type: 'number',
        attributes: {
            min: MIN_DURATION, max: MAX_DURATION, step: 10, 'aria-label': 'How long a site stays allowed, in seconds'
        }
    } );
    const row = createSettingRow( {
        title: 'How long a site stays allowed',
        description: ' ',
        control: createElement( 'span', { className: 'with-unit', children: [ input, 'seconds' ] } )
    } );
    const detail = row.querySelector( '.detail' );
    let saved = DEFAULT_DURATION;

    function show( seconds ) {
        input.value = seconds;
        detail.textContent = formatDuration( seconds );
    }

    async function load() {
        saved = ( await readSettings( { [ DURATION_KEY ]: DEFAULT_DURATION } ) )[ DURATION_KEY ] || DEFAULT_DURATION;
        show( saved );
    }

    input.addEventListener( 'input', () => {
        const seconds = parseInt( input.value, 10 );
        if ( seconds > 0 ) detail.textContent = formatDuration( seconds );
    } );
    input.addEventListener( 'change', async () => {
        const typed = parseInt( input.value, 10 );
        const seconds = Number.isNaN( typed ) ? saved : Math.max( MIN_DURATION, Math.min( MAX_DURATION, typed ) );
        show( seconds );
        if ( await problem.guard( () => saveSettings( { [ DURATION_KEY ]: seconds } ), 'Couldn\u2019t save it.' ) ) {
            saved = seconds;
        } else {
            show( saved );
        }
    } );
    watchStorage( { isRelevant: key => key === DURATION_KEY, onChange: load, signal } );

    const element = createSection( {
        title: 'Getting past a block',
        description: 'A blocked page can be opened for a while. This sets for how long.',
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ), problem.element ]
    } );
    return { element, load };
}

export async function mountPage( container, { signal, announce } ) {
    const blockedSites = createBlockedSites( { signal, announce } );
    const duration = createDurationSetting( signal );
    watchStorage( {
        areas: [ 'sync', 'local' ],
        isRelevant: key => key === 'blockedUrls' || key === ALLOWANCES_KEY,
        onChange: blockedSites.refresh,
        signal
    } );
    await Promise.all( [ blockedSites.refresh(), duration.load() ] );
    container.append( blockedSites.element, duration.element );
}
