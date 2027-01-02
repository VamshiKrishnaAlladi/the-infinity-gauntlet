import '../../dark-mode.js';
import { createAddButton, createButton, createIconButton, createPillChoice } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import {
    createChoiceRow, createEmptyRow, createField, createProblemLine, createRow, createRowText, createRowsBox,
    createSection, createSiteMark, replaceRows
} from '../../ui/page-parts.js';
import { getSiteInitial } from '../../utils/page-context.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';
import {
    DEFAULT_CHOICES, DEFAULT_SETTINGS, OVERRIDE_OPTIONS, getDefaultChanges, getDefaultChoice, getScheduleTimes,
    isAppearanceKey, readSitePreferences, savePreference
} from './settings.js';

const darkMode = globalThis.InfinityGauntletDarkMode;
const { DARK_MODE_START_TIME_KEY, DARK_MODE_END_TIME_KEY } = darkMode;
// Not a storage key, so no override can share the new override card's key.
const NEW_SITE_KEY = ':new-site';

function createTimeField( id, label ) {
    return createElement( 'input', { className: 'field', attributes: { id, type: 'time', 'aria-label': label } } );
}

// The Default row. Scheduled shows its hours on the same row, just before the pill.
function createAllSitesSection() {
    const problem = createProblemLine();
    const start = createTimeField( 'dark-mode-start', 'Dark from' );
    const end = createTimeField( 'dark-mode-end', 'Dark until' );
    const times = createElement( 'div', { className: 'time-range', children: [ start, 'to', end ] } );
    let settings = DEFAULT_SETTINGS;
    let shown = getDefaultChoice( settings );
    let pill = createDefaultPill();
    const row = createChoiceRow( { title: 'Default', control: [ times, pill ] } );

    function createDefaultPill() {
        return createPillChoice( {
            label: 'Default for all sites',
            options: DEFAULT_CHOICES,
            selected: shown,
            onSelect: value => {
                shown = value;
                return save( getDefaultChanges( value ) );
            }
        } );
    }

    // The pill marks a press by itself, so it is only built again when the choice changed somewhere else.
    function show() {
        const choice = getDefaultChoice( settings );
        const schedule = getScheduleTimes( settings );
        start.value = schedule.start;
        end.value = schedule.end;
        times.hidden = choice !== 'scheduled';
        if ( choice === shown ) return;
        shown = choice;
        const next = createDefaultPill();
        pill.replaceWith( next );
        pill = next;
    }

    async function load() {
        settings = await readSettings( DEFAULT_SETTINGS );
        show();
    }

    async function save( changes ) {
        const isSaved = await problem.guard( () => saveSettings( changes ), 'Couldn\u2019t save it.' );
        if ( isSaved ) settings = { ...settings, ...changes };
        show();
        return isSaved;
    }

    // A half-typed time reads as empty and is put back. A schedule that ends when it starts would be dark all day,
    // which is what Dark is for.
    function saveTime( key, input ) {
        const other = key === DARK_MODE_START_TIME_KEY ? end : start;
        if ( input.value && input.value === other.value ) {
            problem.show( 'Pick an end time that differs from the start, or choose Dark.' );
            show();
        } else if ( input.value ) {
            save( { [ key ]: input.value } );
        } else {
            show();
        }
    }

    start.addEventListener( 'change', () => saveTime( DARK_MODE_START_TIME_KEY, start ) );
    end.addEventListener( 'change', () => saveTime( DARK_MODE_END_TIME_KEY, end ) );

    const element = createSection( {
        title: 'All sites',
        children: [ createRowsBox( { rows: [ row ] } ), problem.element ]
    } );
    return { element, load };
}

function getSiteName( key ) {
    const hostname = key.slice( darkMode.SITE_PREFERENCE_PREFIX.length );
    return hostname === 'file:' ? 'Local files' : hostname;
}

// The storage key of a typed address, or null when it isn't one.
function readSiteKey( text ) {
    const trimmed = text.trim();
    if ( !trimmed ) return null;
    try {
        const url = new URL( /^[a-z][a-z\d+.-]*:\/\//i.test( trimmed ) ? trimmed : `https://${trimmed}` );
        const isSite = [ 'http:', 'https:' ].includes( url.protocol ) &&
            ( url.hostname.includes( '.' ) || url.hostname === 'localhost' );
        return isSite ? darkMode.getSitePreferenceKey( url.href ) : null;
    } catch {
        return null;
    }
}

// A card at the top of the list for a new override. Add or Enter saves it; × or Escape closes it.
function createAddCard( { onSubmit, onClose } ) {
    const problem = createProblemLine( 'override-address-problem' );
    const address = createField( {
        id: 'override-address',
        label: 'Site address',
        attributes: {
            placeholder: 'example.com', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
            'aria-describedby': 'override-address-problem'
        }
    } );
    address.element.className = 'grow';
    let choice = 'on';
    let pill = createChoicePill();
    const close = createIconButton( { label: 'Close new override', icon: 'close', onClick: onClose } );
    close.title = 'Close';
    const add = createButton( { label: 'Add', variant: 'primary' } );
    add.type = 'submit';
    const form = createElement( 'form', {
        className: 'editor',
        attributes: { novalidate: '', 'aria-label': 'New override' },
        children: [
            createElement( 'div', { className: 'editor-top', children: [
                createElement( 'span', { className: 'card-title', children: [ 'New override' ] } ), close
            ] } ),
            createElement( 'div', { className: 'formline', children: [ address.element, pill ] } ),
            problem.element,
            createElement( 'div', { className: 'editor-foot', children: [ add ] } )
        ]
    } );
    const element = createRow( NEW_SITE_KEY, [ form ] );
    element.classList.add( 'site-card' );

    function createChoicePill() {
        return createPillChoice( {
            label: 'New override',
            options: OVERRIDE_OPTIONS,
            selected: choice,
            onSelect: value => {
                choice = value;
                return true;
            }
        } );
    }

    form.addEventListener( 'submit', event => {
        event.preventDefault();
        onSubmit();
    } );
    form.addEventListener( 'input', () => {
        address.input.setAttribute( 'aria-invalid', 'false' );
        problem.clear();
    } );
    element.addEventListener( 'keydown', event => {
        if ( event.key !== 'Escape' ) return;
        event.preventDefault();
        onClose();
    } );

    return {
        element, problem,
        input: address.input,
        readKey: () => readSiteKey( address.input.value ),
        readChoice: () => choice,
        markInvalid: isInvalid => address.input.setAttribute( 'aria-invalid', String( isInvalid ) ),
        // A new override starts as the opposite of what the Default gives most of the time.
        reset( defaultChoice ) {
            address.input.value = '';
            choice = defaultChoice === 'dark' ? 'off' : 'on';
            address.input.setAttribute( 'aria-invalid', 'false' );
            problem.clear();
            const next = createChoicePill();
            pill.replaceWith( next );
            pill = next;
        }
    };
}

// Each override is fixed: the site stays light or dark whatever the Default is. Removing one hands the site back
// to the Default.
function createOverridesSection() {
    const problem = createProblemLine();
    const list = createRowsBox( { tag: 'ul', label: 'Overrides' } );
    const card = createAddCard( { onSubmit: submitCard, onClose: () => closeCard() } );
    const addSite = createAddButton( { label: 'Add site', ariaLabel: 'Add override', onClick: openCard } );
    let overrides = [];
    let defaultChoice = 'light';
    let isAdding = false;
    let focusAfterDraw = null;

    function createSiteRow( [ key, preference ] ) {
        const name = getSiteName( key );
        return createRow( key, [
            createSiteMark( getSiteInitial( name ) ),
            createRowText( { title: name } ),
            createPillChoice( {
                label: `Dark mode on ${name}`,
                options: OVERRIDE_OPTIONS,
                selected: preference,
                onSelect: value => problem.guard( () => savePreference( key, value ), 'Couldn\u2019t save it.' )
            } ),
            createIconButton( {
                label: `Remove ${name}`,
                icon: 'trash',
                async onClick() {
                    focusAfterDraw = addSite;
                    await problem.guard( () => savePreference( key, 'auto' ), 'Couldn\u2019t remove it.' );
                }
            } )
        ] );
    }

    function draw() {
        const rows = overrides.map( createSiteRow );
        const siteRows = rows.length > 0 ? rows : [ createEmptyRow( 'No overrides' ) ];
        replaceRows( list, isAdding ? [ card.element, ...siteRows ] : siteRows );
        const target = typeof focusAfterDraw === 'string'
            ? rows.find( row => row.dataset.key === focusAfterDraw )?.querySelector( '[aria-pressed="true"]' )
            : focusAfterDraw;
        focusAfterDraw = null;
        target?.focus();
    }

    async function load() {
        const [ stored, settings ] = await Promise.all( [ readSitePreferences(), readSettings( DEFAULT_SETTINGS ) ] );
        overrides = stored.sort( ( [ a ], [ b ] ) => getSiteName( a ).localeCompare( getSiteName( b ) ) );
        defaultChoice = getDefaultChoice( settings );
        draw();
    }

    function openCard() {
        if ( !isAdding ) {
            isAdding = true;
            card.reset( defaultChoice );
            draw();
        }
        card.input.focus();
    }

    function closeCard() {
        isAdding = false;
        focusAfterDraw = addSite;
        draw();
    }

    async function submitCard() {
        const key = card.readKey();
        if ( !key ) {
            card.markInvalid( true );
            card.problem.show( 'Enter an address such as example.com.' );
            card.input.focus();
            return;
        }
        if ( await card.problem.guard( () => savePreference( key, card.readChoice() ), 'Couldn\u2019t save it.' ) ) {
            isAdding = false;
            focusAfterDraw = key;
            await load();
        }
    }

    const element = createSection( { title: 'Overrides', action: addSite, children: [ list, problem.element ] } );
    return { element, load };
}

export async function mountPage( container, { signal } ) {
    const sections = [ createAllSitesSection(), createOverridesSection() ];
    const load = () => Promise.all( sections.map( section => section.load() ) );
    await load();
    watchStorage( {
        isRelevant: isAppearanceKey,
        onChange: () => load().catch( error => console.error( 'Main page: Error reading dark mode settings:', error ) ),
        signal
    } );
    container.append( ...sections.map( section => section.element ) );
}
