( () => {
    'use strict';

    const { LINKEDIN_MINI_PLAYER_KEY } = globalThis.InfinityGauntletYouTube;

    // Answered by linkedin-captions.js.
    const moveCaptionsOn = () => document.dispatchEvent( new Event( 'infinity-gauntlet-video-time' ) );

    // Signed in, the page has a menu instead of a button, with "Off" before the languages.
    let lastLanguage = null;
    const labelOf = item => item.querySelector( '.vjs-menu-item-text' )?.textContent.trim() ?? '';

    // "Off" makes the page forget the language, so go back to the last one seen, or else to the page's own.
    function chooseLanguage( items ) {
        const language = ( document.documentElement.lang || 'en' ).replace( '_', '-' );
        const name = new Intl.DisplayNames( language, { type: 'language' } ).of( language.split( '-' )[ 0 ] ).toLowerCase();
        return items.find( item => labelOf( item ) === lastLanguage )
            ?? items.find( item => labelOf( item ).toLowerCase().startsWith( name ) )
            ?? items[ 0 ];
    }

    function readCaptionMenu( menu, isOn ) {
        const [ off, ...languages ] = menu.querySelectorAll( '.vjs-menu-item' );
        if ( !languages.length ) return null;
        const selected = languages.find( item => item.classList.contains( 'vjs-selected' ) );
        if ( selected ) lastLanguage = labelOf( selected );
        return { isOn, press: () => ( isOn ? off : chooseLanguage( languages ) ).click() };
    }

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
        getCaptionToggle() {
            const toggle = document.querySelector( '.video-js :is( .vjs-captions-toggle, .vjs-captions-menu-toggle ):not( .vjs-hidden )' );
            if ( !toggle ) return null;
            const isOn = toggle.classList.contains( 'vjs-captions-active' );
            return toggle.classList.contains( 'vjs-captions-toggle' )
                ? { isOn, press: () => toggle.click() }
                : readCaptionMenu( toggle, isOn );
        },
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
            observer.observe( document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: [ 'class' ] } );
            return () => observer.disconnect();
        }
    };

    globalThis.InfinityGauntletMiniPlayer.addMiniPlayer( linkedinLearning );
} )();
