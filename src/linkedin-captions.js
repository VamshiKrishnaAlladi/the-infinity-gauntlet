// Runs in the page's own world, because an isolated script can't reach its Video.js player.
{
    const CAPTION_KINDS = [ 'captions', 'subtitles' ];
    const isCaptions = track => CAPTION_KINDS.includes( track.kind );
    const fixedDisplays = new WeakSet();

    // When a lesson starts muted, LinkedIn shows the first track of any kind, which can be its streaming data. The
    // player draws only one track, so that would also replace the captions.
    function drawOnlyCaptions( player ) {
        const display = player.getChild?.( 'textTrackDisplay' );
        const updateForTrack = display?.updateForTrack;
        if ( typeof updateForTrack !== 'function' || fixedDisplays.has( display ) ) return;
        fixedDisplays.add( display );
        display.updateForTrack = shown => {
            const isData = [ shown ].flat().some( track => track.kind === 'metadata' );
            const captions = () => Array.from( player.textTracks() ).filter( track => track.mode === 'showing' && isCaptions( track ) );
            updateForTrack.call( display, isData ? captions().slice( 0, 1 ) : shown );
        };
        display.updateDisplay();
    }

    // Video.js moves captions on with a frame callback. The browser can stop calling it for good once the video has
    // changed windows, even after the video is back, so the time updates of a moved video do it instead.
    function moveCaptionsOn( player ) {
        for ( const track of Array.from( player.textTracks?.() ?? [] ) ) {
            if ( !isCaptions( track ) || track.mode === 'disabled' || !track.stopTracking || !track.timeupdateHandler ) continue;
            // The handler asks for the next frame callback, so the pending one goes first.
            track.stopTracking();
            track.timeupdateHandler( {} );
        }
    }

    document.addEventListener( 'infinity-gauntlet-video-time', () => {
        for ( const { player } of document.querySelectorAll( '.video-js' ) ) {
            if ( !player ) continue;
            drawOnlyCaptions( player );
            moveCaptionsOn( player );
        }
    } );
}
