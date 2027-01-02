import '../../dark-mode.js';
import { createPillChoice } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import {
    createEmptyRow, createProblemLine, createRow, createRowText, createRowsBox, createSection, createSettingRow,
    createSiteMark, replaceRows
} from '../../ui/page-parts.js';
import { getSiteInitial } from '../../utils/page-context.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';
import {
    DEFAULT_SETTINGS, PREFERENCE_OPTIONS, getScheduleTimes, isAppearanceKey, readSitePreferences, savePreference
} from './settings.js';

const darkMode = globalThis.InfinityGauntletDarkMode;
const {
    ALWAYS_DARK_MODE_KEY, DARK_MODE_SCHEDULE_KEY, DARK_MODE_START_TIME_KEY, DARK_MODE_END_TIME_KEY
} = darkMode;
const MODES = [
    { value: 'manual', title: 'Only when I turn it on', description: 'Use On for a site in the popup.' },
    { value: 'always', title: 'Always' },
    { value: 'night', title: 'At night' }
];

function getMode( settings ) {
    if ( settings[ ALWAYS_DARK_MODE_KEY ] === true ) return 'always';
    return settings[ DARK_MODE_SCHEDULE_KEY ] === true ? 'night' : 'manual';
}

function createModeOption( { value, title, description } ) {
    const input = createElement( 'input', { attributes: { type: 'radio', name: 'dark-mode', value } } );
    return { element: createSettingRow( { lead: input, title, description, className: 'pick' } ), input };
}

function createTimeField( id, label ) {
    return createElement( 'input', { className: 'field', attributes: { id, type: 'time', 'aria-label': label } } );
}

// The hours sit at the end of the At night row. They are outside its label, so they aren't read as part of its name.
function createDarkModeSection() {
    const problem = createProblemLine();
    const options = MODES.map( createModeOption );
    const start = createTimeField( 'dark-mode-start', 'Starts' );
    const end = createTimeField( 'dark-mode-end', 'Ends' );
    const times = createElement( 'div', { className: 'time-range', children: [ start, 'to', end ] } );
    const night = options.find( ( { input } ) => input.value === 'night' );
    const rows = options.map( ( { element } ) => element === night.element
        ? createElement( 'div', { className: 'pick-row', children: [ element, times ] } )
        : element );
    let settings = DEFAULT_SETTINGS;

    function show() {
        const mode = getMode( settings );
        const schedule = getScheduleTimes( settings );
        for ( const { input } of options ) input.checked = input.value === mode;
        start.value = schedule.start;
        end.value = schedule.end;
        times.hidden = mode !== 'night';
    }

    async function load() {
        settings = await readSettings( DEFAULT_SETTINGS );
        show();
    }

    async function save( changes ) {
        if ( await problem.guard( () => saveSettings( changes ), 'Couldn\u2019t save it.' ) ) {
            settings = { ...settings, ...changes };
        }
        show();
    }

    // A half-typed time reads as empty, and is put back to the saved one.
    function saveTime( key, input ) {
        if ( input.value ) save( { [ key ]: input.value } );
        else show();
    }

    for ( const { input } of options ) {
        input.addEventListener( 'change', () => save( {
            [ ALWAYS_DARK_MODE_KEY ]: input.value === 'always',
            [ DARK_MODE_SCHEDULE_KEY ]: input.value === 'night'
        } ) );
    }
    start.addEventListener( 'change', () => saveTime( DARK_MODE_START_TIME_KEY, start ) );
    end.addEventListener( 'change', () => saveTime( DARK_MODE_END_TIME_KEY, end ) );

    const element = createSection( {
        title: 'Dark mode',
        description: 'What happens on sites set to Auto.',
        children: [
            createRowsBox( { role: 'radiogroup', label: 'Dark mode', rows } ),
            problem.element
        ]
    } );
    return { element, load };
}

function getSiteName( key ) {
    const hostname = key.slice( darkMode.SITE_PREFERENCE_PREFIX.length );
    return hostname === 'file:' ? 'Local files' : hostname;
}

function createSitesSection() {
    const problem = createProblemLine();
    const list = createRowsBox( { tag: 'ul', label: 'Sites set differently' } );
    const choices = new Map();

    function createSiteRow( key ) {
        const name = getSiteName( key );
        return createRow( key, [
            createSiteMark( getSiteInitial( name ) ),
            createRowText( { title: name } ),
            createPillChoice( {
                label: `Dark mode on ${name}`,
                options: PREFERENCE_OPTIONS,
                selected: choices.get( key ),
                async onSelect( preference ) {
                    const isSaved = await problem.guard( () => savePreference( key, preference ), 'Couldn\u2019t save it.' );
                    if ( isSaved ) choices.set( key, preference );
                    return isSaved;
                }
            } )
        ] );
    }

    // A site set to Auto here stays in the list until the page is opened again, so a slip is easy to undo.
    async function load() {
        const stored = new Map( await readSitePreferences() );
        for ( const key of choices.keys() ) choices.set( key, stored.get( key ) || 'auto' );
        for ( const [ key, preference ] of stored ) choices.set( key, preference );

        const keys = [ ...choices.keys() ].sort( ( a, b ) => getSiteName( a ).localeCompare( getSiteName( b ) ) );
        const empty = createEmptyRow( 'Every site is set to Auto.' );
        replaceRows( list, keys.length > 0 ? keys.map( createSiteRow ) : [ empty ] );
    }

    const element = createSection( {
        title: 'Sites set differently',
        description: 'Set these from the popup, or change them here.',
        children: [ list, problem.element ]
    } );
    return { element, load };
}

export async function mountPage( container, { signal } ) {
    const sections = [ createDarkModeSection(), createSitesSection() ];
    const load = () => Promise.all( sections.map( section => section.load() ) );
    await load();
    watchStorage( {
        isRelevant: isAppearanceKey,
        onChange: () => load().catch( error => console.error( 'Main page: Error reading dark mode settings:', error ) ),
        signal
    } );
    container.append( ...sections.map( section => section.element ) );
}
