import '../../utils/tool-state.js';
import '../../youtube-settings.js';
import { createCheckMenu, createOpenLink } from '../../ui/controls.js';
import { readSettings, saveSettings } from '../../utils/settings-store.js';
import { describeStatus, mountPage } from './page.js';

const {
    HIDE_SHORTS_KEY, HIDE_OTHER_SHORTS_KEY, MINI_PLAYER_KEY, LINKEDIN_MINI_PLAYER_KEY, CANTRILL_MINI_PLAYER_KEY,
    DEFAULT_SETTINGS, isFeatureEnabled
} = globalThis.InfinityGauntletYouTube;
const SHARED_SCRIPTS = [ 'src/utils/tool-state.js', 'src/youtube-settings.js' ];
const YOUTUBE_HOSTNAMES = [ 'www.youtube.com', 'youtube.com', 'music.youtube.com' ];
const COURSE_SITES = [
    { address: 'https://www.linkedin.com/learning/', key: LINKEDIN_MINI_PLAYER_KEY },
    { address: 'https://learn.cantrill.io/', key: CANTRILL_MINI_PLAYER_KEY }
];

// One fact, because the row has little room. The Options menu shows every switch.
export function describeFeatures( settings ) {
    const isHiddenOnHome = isFeatureEnabled( settings, HIDE_SHORTS_KEY );
    if ( isFeatureEnabled( settings, HIDE_OTHER_SHORTS_KEY ) ) return isHiddenOnHome ? 'No Shorts' : 'Shorts only on Home';
    if ( isHiddenOnHome ) return 'No Shorts on Home';
    return isFeatureEnabled( settings, MINI_PLAYER_KEY ) ? 'Mini player on' : 'Nothing changed';
}

const youtubeRow = {
    describe: describeFeatures,
    features: [
        { key: HIDE_SHORTS_KEY, label: 'Hide Shorts on Home' },
        { key: HIDE_OTHER_SHORTS_KEY, label: 'Hide Shorts elsewhere' },
        { key: MINI_PLAYER_KEY, label: 'Mini player button' }
    ]
};
const createCourseRow = key => ( {
    describe: settings => ( isFeatureEnabled( settings, key ) ? 'Mini player on' : 'Mini player off' ),
    features: [ { key, label: 'Mini player button' } ]
} );

const findCourseSite = context => COURSE_SITES.find( ( { address } ) => context.url?.startsWith( address ) );

async function mountPopupRow( view, context ) {
    const settings = await readSettings( DEFAULT_SETTINGS );
    const courseSite = findCourseSite( context );
    const { describe, features } = courseSite ? createCourseRow( courseSite.key ) : youtubeRow;
    const status = describe( settings );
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
        view.render( { status: describe( settings ) } );
        return true;
    }

    view.render( {
        status,
        control: createCheckMenu( {
            label: 'Options',
            items: features.map( ( { key, label } ) => ( {
                label,
                checked: isFeatureEnabled( settings, key ),
                onToggle: enabled => toggleFeature( key, enabled )
            } ) )
        } ),
        progress: null
    } );
}

export const youtube = {
    // Saved settings and links use this id, so it stays as the tool grows past YouTube.
    id: 'youtube',
    name: 'Video',
    stone: 'red',
    shapes: '<path class="solid" d="M7 4.500v15L20 12z"/>',
    page: 'src/main.html#/youtube',
    description: 'Hide YouTube Shorts and open videos in a small window on top.',
    contentScripts: [
        { matches: [ 'https://www.youtube.com/*' ], js: [ ...SHARED_SCRIPTS, 'src/youtube-shorts.js' ] },
        {
            matches: [ 'https://www.youtube.com/*', 'https://music.youtube.com/*' ],
            js: [ ...SHARED_SCRIPTS, 'src/mini-player.js', 'src/youtube-player.js' ]
        },
        {
            matches: [ 'https://www.linkedin.com/learning/*' ],
            js: [ ...SHARED_SCRIPTS, 'src/mini-player.js', 'src/caption-menu.js', 'src/linkedin-player.js' ]
        },
        { matches: [ 'https://www.linkedin.com/learning/*' ], js: [ 'src/linkedin-captions.js', 'src/linkedin-background-play.js' ] },
        { matches: [ 'https://learn.cantrill.io/*' ], js: [ ...SHARED_SCRIPTS, 'src/mini-player.js', 'src/cantrill-player.js' ] },
        {
            matches: [ 'https://player.hotmart.com/embed/*' ],
            js: [ ...SHARED_SCRIPTS, 'src/mini-player.js', 'src/caption-menu.js', 'src/hotmart-player.js' ]
        }
    ],
    isAvailable: context => context.kind === 'browser' || YOUTUBE_HOSTNAMES.includes( context.hostname ) ||
        Boolean( findCourseSite( context ) ),
    mountPopupRow,
    describeStatus,
    mountPage
};
