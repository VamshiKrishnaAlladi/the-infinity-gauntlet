import '../../utils/tool-state.js';
import '../../youtube-settings.js';
import { createElement } from '../../ui/elements.js';
import { createColumns, createProblemLine, createSection, createSettingRow, createSwitch } from '../../ui/page-parts.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';

const { HIDE_SHORTS_KEY, HIDE_OTHER_SHORTS_KEY, MINI_PLAYER_KEY, DEFAULT_SETTINGS, isFeatureEnabled } = globalThis.InfinityGauntletYouTube;
const SECTIONS = [
    {
        title: 'Shorts',
        settings: [
            { key: HIDE_SHORTS_KEY, title: 'Hide Shorts on the Home page' },
            {
                key: HIDE_OTHER_SHORTS_KEY,
                title: 'Hide Shorts everywhere else too',
                description: 'Search, channels and the sidebar. May stop working when YouTube changes its pages.'
            }
        ]
    },
    {
        title: 'Mini player',
        settings: [ {
            key: MINI_PLAYER_KEY,
            title: 'Show the mini player button',
            description: 'Adds a button to the player that opens the video in a small window on top.'
        } ]
    }
];

function describeShorts( settings ) {
    const isHiddenOnHome = isFeatureEnabled( settings, HIDE_SHORTS_KEY );
    if ( isFeatureEnabled( settings, HIDE_OTHER_SHORTS_KEY ) ) return isHiddenOnHome ? 'hidden' : 'only on Home';
    return isHiddenOnHome ? 'hidden on Home' : 'shown';
}

export async function describeStatus() {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const miniPlayer = isFeatureEnabled( settings, MINI_PLAYER_KEY ) ? 'on' : 'off';
    return `Shorts ${describeShorts( settings )}, mini player button ${miniPlayer}`;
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
    return { element, switches };
}

export async function mountPage( container, { signal } ) {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const sections = SECTIONS.map( section => createSettingsSection( section, settings ) );
    watchStorage( {
        isRelevant: key => key in DEFAULT_SETTINGS,
        onChange( changes ) {
            for ( const [ key, control ] of sections.flatMap( section => [ ...section.switches ] ) ) {
                if ( changes[ key ] ) control.checked = isFeatureEnabled( { [ key ]: changes[ key ].newValue }, key );
            }
        },
        signal
    } );
    container.append( createColumns( ...sections.map( section => [ section.element ] ) ) );
}
