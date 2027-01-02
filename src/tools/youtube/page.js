import '../../utils/tool-state.js';
import '../../youtube-settings.js';
import { createButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { createProblemLine, createSection, createSettingRow, createSwitch } from '../../ui/page-parts.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';

const {
    HIDE_SHORTS_KEY, HIDE_OTHER_SHORTS_KEY, MINI_PLAYER_KEY, LINKEDIN_MINI_PLAYER_KEY, CANTRILL_MINI_PLAYER_KEY,
    MINI_PLAYER_LAYOUT_KEY, DEFAULT_SETTINGS, isFeatureEnabled
} = globalThis.InfinityGauntletYouTube;
const SECTIONS = [
    {
        title: 'Mini player',
        settings: [
            {
                key: MINI_PLAYER_KEY,
                title: 'Show the mini player button',
                description: 'On YouTube and YouTube Music. Opens the video in a small window on top.'
            },
            {
                key: LINKEDIN_MINI_PLAYER_KEY,
                title: 'Show it on LinkedIn Learning',
                description: 'The same button, for course videos.'
            },
            {
                key: CANTRILL_MINI_PLAYER_KEY,
                title: 'Show it on learn.cantrill.io',
                description: 'The same button, for Adrian Cantrill\u2019s courses.'
            }
        ]
    },
    {
        title: 'YouTube Shorts',
        settings: [
            { key: HIDE_SHORTS_KEY, title: 'Hide Shorts on the Home page' },
            {
                key: HIDE_OTHER_SHORTS_KEY,
                title: 'Hide Shorts everywhere else too',
                description: 'Search, channels and the sidebar. May stop working when YouTube changes its pages.'
            }
        ]
    }
];
const MINI_PLAYER_PLACES = [
    [ MINI_PLAYER_KEY, 'YouTube' ], [ LINKEDIN_MINI_PLAYER_KEY, 'LinkedIn Learning' ], [ CANTRILL_MINI_PLAYER_KEY, 'learn.cantrill.io' ]
];

function describeShorts( settings ) {
    const isHiddenOnHome = isFeatureEnabled( settings, HIDE_SHORTS_KEY );
    if ( isFeatureEnabled( settings, HIDE_OTHER_SHORTS_KEY ) ) return isHiddenOnHome ? 'hidden' : 'only on Home';
    return isHiddenOnHome ? 'hidden on Home' : 'shown';
}

function describeMiniPlayer( settings ) {
    const places = MINI_PLAYER_PLACES.filter( ( [ key ] ) => isFeatureEnabled( settings, key ) ).map( ( [ , name ] ) => name );
    if ( !places.length ) return 'off';
    return places.length === MINI_PLAYER_PLACES.length ? 'on' : `only on ${places.join( ' and ' )}`;
}

export async function describeStatus() {
    const settings = await readSettings( DEFAULT_SETTINGS );
    return `Shorts ${describeShorts( settings )}, mini player button ${describeMiniPlayer( settings )}`;
}

function createSettingsSection( { title: sectionTitle, settings: sectionSettings }, settings ) {
    const problem = createProblemLine();
    const switches = new Map();
    const rows = sectionSettings.map( ( { key, title, description } ) => {
        const control = createSwitch( {
            label: title,
            checked: isFeatureEnabled( settings, key ),
            onChange: isOn => problem.guard( () => saveSettings( { [ key ]: isOn } ), 'Couldn\u2019t save it.' )
        } );
        switches.set( key, control );
        return createSettingRow( { title, description, control } );
    } );
    const element = createSection( {
        title: sectionTitle,
        children: [ createElement( 'div', { className: 'box rows', children: rows } ), problem.element ]
    } );
    return { element, switches, rows: element.querySelector( '.rows' ), problem };
}

async function addPlaceRow( { rows, problem }, { signal, announce } ) {
    const { [ MINI_PLAYER_LAYOUT_KEY ]: saved } = await chrome.storage.local.get( [ MINI_PLAYER_LAYOUT_KEY ] );
    const reset = createButton( {
        label: 'Reset',
        ariaLabel: 'Reset the mini player\u2019s size and position',
        onClick: async () => {
            const isReset = await problem.guard(
                () => chrome.storage.local.remove( MINI_PLAYER_LAYOUT_KEY ), 'Couldn\u2019t reset it.'
            );
            if ( !isReset ) return;
            rows.querySelector( 'input' ).focus();
            announce( 'The mini player will open at its default size and position.' );
        }
    } );
    reset.disabled = !saved;
    watchStorage( {
        areas: [ 'local' ],
        isRelevant: key => key === MINI_PLAYER_LAYOUT_KEY,
        onChange: changes => { reset.disabled = !changes[ MINI_PLAYER_LAYOUT_KEY ].newValue; },
        signal
    } );
    rows.append( createSettingRow( {
        title: 'Size and position',
        description: 'The mini player opens the way you last left it.',
        control: reset,
        tag: 'div'
    } ) );
}

export async function mountPage( container, { signal, announce } ) {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const sections = SECTIONS.map( section => createSettingsSection( section, settings ) );
    await addPlaceRow( sections.find( section => section.switches.has( MINI_PLAYER_KEY ) ), { signal, announce } );
    watchStorage( {
        isRelevant: key => key in DEFAULT_SETTINGS,
        onChange( changes ) {
            for ( const [ key, control ] of sections.flatMap( section => [ ...section.switches ] ) ) {
                if ( changes[ key ] ) control.checked = isFeatureEnabled( { [ key ]: changes[ key ].newValue }, key );
            }
        },
        signal
    } );
    container.append( ...sections.map( section => section.element ) );
}
