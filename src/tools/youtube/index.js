import '../../utils/tool-state.js';
import '../../youtube-settings.js';
import { createCheckMenu, createOpenLink } from '../../ui/controls.js';
import { readSettings, saveSettings } from '../../utils/settings-store.js';

const { HIDE_SHORTS_KEY, MINI_PLAYER_KEY, isFeatureEnabled } = globalThis.InfinityGauntletYouTube;
const YOUTUBE_HOSTNAMES = [ 'www.youtube.com', 'youtube.com', 'music.youtube.com' ];
const FEATURES = [
    { key: HIDE_SHORTS_KEY, label: 'Hide Shorts' },
    { key: MINI_PLAYER_KEY, label: 'Mini player button' }
];
const DEFAULT_SETTINGS = { [ HIDE_SHORTS_KEY ]: true, [ MINI_PLAYER_KEY ]: true };

export function describeFeatures( settings ) {
    const hidesShorts = isFeatureEnabled( settings, HIDE_SHORTS_KEY );
    const hasMiniPlayer = isFeatureEnabled( settings, MINI_PLAYER_KEY );
    if ( hidesShorts && hasMiniPlayer ) return 'No Shorts, mini player on';
    if ( hidesShorts ) return 'No Shorts';
    return hasMiniPlayer ? 'Mini player on' : 'Nothing changed';
}

async function mountPopupRow( view, context ) {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const status = describeFeatures( settings );
    if ( context.kind === 'browser' ) {
        view.render( { status, control: createOpenLink( youtube ), progress: null } );
        return;
    }

    async function toggleFeature( key, enabled ) {
        const isSaved = await view.run(
            () => saveSettings( { [ key ]: enabled } ),
            'Couldn\u2019t save it'
        );
        if ( !isSaved ) return false;
        settings[ key ] = enabled;
        view.render( { status: describeFeatures( settings ) } );
        return true;
    }

    view.render( {
        status,
        control: createCheckMenu( {
            label: 'Options',
            items: FEATURES.map( ( { key, label } ) => ( {
                label,
                checked: isFeatureEnabled( settings, key ),
                onToggle: enabled => toggleFeature( key, enabled )
            } ) )
        } ),
        progress: null
    } );
}

export const youtube = {
    id: 'youtube',
    name: 'YouTube',
    stone: 'red',
    shapes: '<path class="solid" d="M7 4.500v15L20 12z"/>',
    page: 'src/settings.html#youtube',
    isAvailable: context => context.kind === 'browser' || YOUTUBE_HOSTNAMES.includes( context.hostname ),
    mountPopupRow
};
