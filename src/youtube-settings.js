( function ( root, factory ) {
    const api = factory();

    root.InfinityGauntletYouTube = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const HIDE_SHORTS_KEY = 'youtubeHideShorts';
    const MINI_PLAYER_KEY = 'youtubeMiniPlayer';

    // Both features predate their switches, so a missing value means on.
    function isFeatureEnabled( settings, key ) {
        return settings?.[ key ] !== false;
    }

    async function watchFeature( key, onChange ) {
        let changedWhileLoading = false;

        chrome.storage.onChanged.addListener( ( changes, areaName ) => {
            if ( areaName !== 'sync' || !changes[ key ] ) return;
            changedWhileLoading = true;
            onChange( isFeatureEnabled( { [ key ]: changes[ key ].newValue }, key ) );
        } );

        let settings = {};
        try {
            settings = await chrome.storage.sync.get( [ key ] );
        } catch ( error ) {
            console.error( 'Failed to load YouTube settings:', error );
        }
        if ( !changedWhileLoading ) onChange( isFeatureEnabled( settings, key ) );
    }

    return {
        HIDE_SHORTS_KEY,
        MINI_PLAYER_KEY,
        isFeatureEnabled,
        watchFeature
    };
} );
