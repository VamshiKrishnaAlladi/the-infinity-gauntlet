// Runs in the page's own world, because an isolated script can't reach its Video.js player.
// Video.js moves captions on with a frame callback. The browser can stop calling it for good once the video has
// changed windows, even after the video is back, so the time updates of a moved video do it instead.
document.addEventListener( 'infinity-gauntlet-video-time', () => {
    for ( const { player } of document.querySelectorAll( '.video-js' ) ) {
        const tracks = player?.textTracks?.() ?? [];
        for ( let index = 0; index < tracks.length; index++ ) {
            const track = tracks[ index ];
            if ( track.mode === 'disabled' || !track.stopTracking || !track.timeupdateHandler ) continue;
            // The handler asks for the next frame callback, so the pending one goes first.
            track.stopTracking();
            track.timeupdateHandler( {} );
        }
    }
} );
