import '../../utils/tool-state.js';
import '../../youtube-settings.js';
import { createElement } from '../../ui/elements.js';
import { createProblemLine, createSection, createSettingRow, createSiteMark, createSwitch } from '../../ui/page-parts.js';
import { readSettings, saveSettings, watchStorage } from '../../utils/settings-store.js';

const {
    HIDE_SHORTS_KEY, HIDE_OTHER_SHORTS_KEY, MINI_PLAYER_KEY, LINKEDIN_MINI_PLAYER_KEY, CANTRILL_MINI_PLAYER_KEY,
    DEFAULT_SETTINGS, isFeatureEnabled
} = globalThis.InfinityGauntletYouTube;
const SECTIONS = [
    {
        title: 'Mini player',
        settings: [
            { key: MINI_PLAYER_KEY, mark: 'Y', title: 'YouTube and YouTube Music' },
            { key: LINKEDIN_MINI_PLAYER_KEY, mark: 'L', title: 'LinkedIn Learning' },
            { key: CANTRILL_MINI_PLAYER_KEY, mark: 'C', title: 'learn.cantrill.io' }
        ].map( setting => ( { ...setting, label: `Mini player on ${setting.title}` } ) )
    },
    {
        title: 'YouTube Shorts',
        settings: [
            { key: HIDE_SHORTS_KEY, title: 'Hide on the Home page', label: 'Hide Shorts on the Home page' },
            { key: HIDE_OTHER_SHORTS_KEY, title: 'Hide everywhere else', label: 'Hide Shorts everywhere else' }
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
    const rows = sectionSettings.map( ( { key, mark, title, label } ) => {
        const control = createSwitch( {
            label,
            checked: isFeatureEnabled( settings, key ),
            onChange: isOn => problem.guard( () => saveSettings( { [ key ]: isOn } ), 'Couldn\u2019t save it.' )
        } );
        switches.set( key, control );
        return createSettingRow( { lead: mark && createSiteMark( mark ), title, control } );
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
    container.append( ...sections.map( section => section.element ) );
}
