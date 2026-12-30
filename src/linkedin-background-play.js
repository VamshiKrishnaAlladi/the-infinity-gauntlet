// Runs in the page's own world, because an isolated script can't reach its Video.js player.
// Two LinkedIn plugins pause a video once its page is hidden, even while the mini player shows it. Only the check
// each one makes changes, so the page's other pauses and its progress reports stay as they are.
{
    // "playbackAudit" pauses a second later. "visibilityMonitor" pauses at once, but only a video without sound.
    const PAUSE_CHECKS = { playbackAudit: '_shouldPause', visibilityMonitor: 'isMuted' };
    const allowedPlugins = new WeakSet();
    const isMiniPlayerOpen = () => Boolean( window.documentPictureInPicture?.window );

    function allowBackgroundPlay( plugin, checkName ) {
        const check = plugin?.[ checkName ];
        if ( typeof check !== 'function' || allowedPlugins.has( plugin ) ) return;
        allowedPlugins.add( plugin );
        plugin[ checkName ] = () => !isMiniPlayerOpen() && check.call( plugin );
    }

    document.addEventListener( 'infinity-gauntlet-video-time', () => {
        for ( const { player } of document.querySelectorAll( '.video-js' ) ) {
            for ( const [ name, checkName ] of Object.entries( PAUSE_CHECKS ) ) {
                // Reading a plugin that is off would switch it on.
                if ( player?.usingPlugin?.( name ) ) allowBackgroundPlay( player[ name ](), checkName );
            }
        }
    } );
}
