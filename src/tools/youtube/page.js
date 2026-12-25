import '../../utils/tool-state.js';
import '../../youtube-settings.js';
import { createElement } from '../../ui/elements.js';
import { createProblemLine, createSection, createSettingRow, createSwitch } from '../../ui/page-parts.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';

const { HIDE_SHORTS_KEY, MINI_PLAYER_KEY, isFeatureEnabled } = globalThis.InfinityGauntletYouTube;
const SETTINGS = [
    { section: 'Shorts', key: HIDE_SHORTS_KEY, title: 'Hide Shorts on the Home page' },
    {
        section: 'Mini player',
        key: MINI_PLAYER_KEY,
        title: 'Show the mini player button',
        description: 'Adds a button to the player that opens the video in a small window on top.'
    }
];

export const DEFAULT_SETTINGS = { [ HIDE_SHORTS_KEY ]: true, [ MINI_PLAYER_KEY ]: true };

export async function describeStatus() {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const shorts = isFeatureEnabled( settings, HIDE_SHORTS_KEY ) ? 'hidden' : 'shown';
    const miniPlayer = isFeatureEnabled( settings, MINI_PLAYER_KEY ) ? 'on' : 'off';
    return `Shorts ${shorts}, mini player button ${miniPlayer}`;
}

function createSettingSection( { section, key, title, description }, settings ) {
    const problem = createProblemLine();
    const control = createSwitch( {
        label: title,
        checked: isFeatureEnabled( settings, key ),
        onChange: isOn => problem.guard( () => saveSettings( { [ key ]: isOn } ), 'Couldn\u2019t save it.' )
    } );
    const row = createSettingRow( { title, description, control } );
    const element = createSection( {
        title: section,
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ), problem.element ]
    } );
    return { element, control, key };
}

export async function mountPage( container, { signal } ) {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const sections = SETTINGS.map( setting => createSettingSection( setting, settings ) );
    watchStorage( {
        isRelevant: key => key in DEFAULT_SETTINGS,
        onChange( changes ) {
            for ( const { key, control } of sections ) {
                if ( changes[ key ] ) control.checked = changes[ key ].newValue !== false;
            }
        },
        signal
    } );
    container.append( ...sections.map( section => section.element ) );
}
