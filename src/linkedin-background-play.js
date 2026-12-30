// Runs in the page's own world, because an isolated script can't reach its Video.js player.
// LinkedIn's "playbackAudit" plugin pauses a video about a second after its page is hidden, even while the mini
// player shows it. Only that decision changes, so the page's other pauses and its progress reports stay as they are.
{
    const allowedPlugins = new WeakSet();
    const isMiniPlayerOpen = () => Boolean( window.documentPictureInPicture?.window );

    function allowBackgroundPlay( plugin ) {
        const shouldPause = plugin?._shouldPause;
        if ( typeof shouldPause !== 'function' || allowedPlugins.has( plugin ) ) return;
        allowedPlugins.add( plugin );
        plugin._shouldPause = () => !isMiniPlayerOpen() && shouldPause.call( plugin );
    }

    // Each player brings its own plugin, and its pause comes a second after the first time update.
    document.addEventListener( 'infinity-gauntlet-video-time', () => {
        for ( const { player } of document.querySelectorAll( '.video-js' ) ) {
            // Reading a plugin that is off would switch it on.
            if ( player?.usingPlugin?.( 'playbackAudit' ) ) allowBackgroundPlay( player.playbackAudit() );
        }
    } );
}
