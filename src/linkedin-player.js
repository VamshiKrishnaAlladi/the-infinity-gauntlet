( () => {
    'use strict';

    const { LINKEDIN_MINI_PLAYER_KEY } = globalThis.InfinityGauntletYouTube;

    // Answered by linkedin-captions.js.
    const moveCaptionsOn = () => document.dispatchEvent( new Event( 'infinity-gauntlet-video-time' ) );

    // LinkedIn Learning plays its lessons with Video.js, so these are Video.js class names.
    const linkedinLearning = {
        name: 'LinkedIn Learning',
        settingKey: LINKEDIN_MINI_PLAYER_KEY,
        button: {
            className: 'vjs-control',
            style: 'width:32px;height:32px;padding:0;flex:none',
            iconStyle: 'width:20px;height:20px',
            findNext: controls => controls.querySelector( ':scope > .vjs-fullscreen-control' )
        },
        findVideo: () => document.querySelector( '.video-js video.vjs-tech' ),
        findControls: () => ( location.pathname.startsWith( '/learning/' )
            ? document.querySelector( '.video-js .vjs-control-bar' )
            : null ),
        // Video.js draws captions beside the video, so they don't move with it.
        getCaption: () => [ ...document.querySelectorAll( '.video-js .vjs-text-track-cue' ) ]
            .map( cue => cue.textContent.trim() ).join( '\n' ),
        // Stays on after the video is back, because the page's captions need it from then on too.
        onVideoTaken: video => video.addEventListener( 'timeupdate', moveCaptionsOn ),
        // A lesson can load into the same video or bring a new player, and a quiz has none.
        watchPage( { isVideoGone, sync, switchVideo, waitForNextVideo } ) {
            const observer = new MutationObserver( () => {
                if ( !isVideoGone() ) {
                    sync();
                    return;
                }
                const next = linkedinLearning.findVideo();
                if ( next ) switchVideo( next );
                else waitForNextVideo();
            } );
            observer.observe( document.documentElement, { subtree: true, childList: true } );
            return () => observer.disconnect();
        }
    };

    globalThis.InfinityGauntletMiniPlayer.addMiniPlayer( linkedinLearning );
} )();
