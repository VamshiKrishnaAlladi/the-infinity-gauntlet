( function ( root, factory ) {
    const toolState = root.InfinityGauntletToolState ||
        ( typeof require !== 'undefined' ? require( './utils/tool-state' ) : null );
    const api = factory( toolState );

    root.InfinityGauntletYouTube = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : this, function ( toolState ) {
    const TOOL_ID = 'youtube';
    const HIDE_SHORTS_KEY = 'youtubeHideShorts';
    const HIDE_OTHER_SHORTS_KEY = 'youtubeHideShortsElsewhere';
    const MINI_PLAYER_KEY = 'youtubeMiniPlayer';
    const LINKEDIN_MINI_PLAYER_KEY = 'linkedinLearningMiniPlayer';
    const CANTRILL_MINI_PLAYER_KEY = 'cantrillMiniPlayer';
    // In Chrome local storage, because a place on one computer's screen means nothing on another's.
    const MINI_PLAYER_LAYOUT_KEY = 'miniPlayerLayout';
    // The picture inside the window; the browser's own bar comes on top of it.
    const MINI_PLAYER_SIZE = { width: 400, height: 225 };
    const DEFAULT_SETTINGS = {
        [ HIDE_SHORTS_KEY ]: true,
        [ HIDE_OTHER_SHORTS_KEY ]: false,
        [ MINI_PLAYER_KEY ]: true,
        [ LINKEDIN_MINI_PLAYER_KEY ]: true,
        [ CANTRILL_MINI_PLAYER_KEY ]: true
    };

    function isFeatureEnabled( settings, key ) {
        return settings?.[ key ] ?? DEFAULT_SETTINGS[ key ];
    }

    async function watchFeature( key, onChange ) {
        const keys = [ key, toolState.getToolKey( TOOL_ID ) ];
        let settings = {};
        let isLoaded = false;
        let reported = null;

        function report() {
            const isEnabled = toolState.isToolEnabled( settings, TOOL_ID ) && isFeatureEnabled( settings, key );
            if ( !isLoaded || isEnabled === reported ) return;
            reported = isEnabled;
            onChange( isEnabled );
        }

        chrome.storage.onChanged.addListener( ( changes, areaName ) => {
            if ( areaName !== 'sync' ) return;
            for ( const changedKey of keys ) {
                if ( changes[ changedKey ] ) settings[ changedKey ] = changes[ changedKey ].newValue;
            }
            report();
        } );

        try {
            const stored = await chrome.storage.sync.get( keys );
            // A change that arrived during the read is newer than what the read returned.
            settings = { ...stored, ...settings };
        } catch ( error ) {
            console.error( 'Failed to load Video settings:', error );
        }
        isLoaded = true;
        report();
    }

    return {
        HIDE_SHORTS_KEY,
        HIDE_OTHER_SHORTS_KEY,
        DEFAULT_SETTINGS,
        MINI_PLAYER_KEY,
        LINKEDIN_MINI_PLAYER_KEY,
        CANTRILL_MINI_PLAYER_KEY,
        MINI_PLAYER_LAYOUT_KEY,
        MINI_PLAYER_SIZE,
        isFeatureEnabled,
        watchFeature
    };
} );
