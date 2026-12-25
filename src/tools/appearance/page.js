import '../../dark-mode.js';
import { createChoice } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import {
    createColumns, createEmptyRow, createField, createProblemLine, createRow, createSection, createSiteMark, createSiteText,
    replaceRows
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
    { value: 'always', title: 'Always', description: 'Every light page.' },
    { value: 'night', title: 'At night', description: 'Between these hours.' }
];

function getMode( settings ) {
    if ( settings[ ALWAYS_DARK_MODE_KEY ] === true ) return 'always';
    return settings[ DARK_MODE_SCHEDULE_KEY ] === true ? 'night' : 'manual';
}

function createModeOption( { value, title, description } ) {
    const input = createElement( 'input', { attributes: { type: 'radio', name: 'dark-mode', value } } );
    const element = createElement( 'label', {
        className: 'pick',
        children: [
            input,
            createElement( 'span', {
                className: 'grow',
                children: [
                    createElement( 'b', { children: [ title ] } ),
                    createElement( 'span', { className: 'small muted detail', children: [ description ] } )
                ]
            } )
        ]
    } );
    return { element, input };
}

function createDarkModeSection() {
    const problem = createProblemLine();
    const options = MODES.map( createModeOption );
    const start = createField( { id: 'dark-mode-start', label: 'Starts', type: 'time' } );
    const end = createField( { id: 'dark-mode-end', label: 'Ends', type: 'time' } );
    const times = createElement( 'div', { className: 'joined', children: [ start.element, end.element ] } );
    let settings = DEFAULT_SETTINGS;

    function show() {
        const mode = getMode( settings );
        const schedule = getScheduleTimes( settings );
        for ( const { input } of options ) input.checked = input.value === mode;
        start.input.value = schedule.start;
        end.input.value = schedule.end;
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
    start.input.addEventListener( 'change', () => saveTime( DARK_MODE_START_TIME_KEY, start.input ) );
    end.input.addEventListener( 'change', () => saveTime( DARK_MODE_END_TIME_KEY, end.input ) );

    const element = createSection( {
        title: 'Dark mode',
        description: 'What happens on sites set to Auto.',
        children: [
            createElement( 'div', {
                className: 'box rows',
                attributes: { role: 'radiogroup', 'aria-label': 'Dark mode' },
                children: [ ...options.map( option => option.element ), times ]
            } ),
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
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': 'Sites set differently' } } );
    const choices = new Map();

    function createSiteRow( key ) {
        const name = getSiteName( key );
        return createRow( key, [
            createSiteMark( getSiteInitial( name ) ),
            createSiteText( name ),
            createChoice( {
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
    container.append( createColumns( ...sections.map( section => [ section.element ] ) ) );
}
