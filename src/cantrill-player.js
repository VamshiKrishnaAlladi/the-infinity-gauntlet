// Runs in the course page, which is the only one allowed to open the mini player. The lesson plays in a frame from
// another site, so the mini player gets a canvas that shows the frame's picture and acts like its video.
( () => {
    'use strict';

    const { CANTRILL_MINI_PLAYER_KEY } = globalThis.InfinityGauntletYouTube;
    const PLAYER_SITE = 'https://player.hotmart.com';
    const lessons = new Map();
    let pressed = null;

    function createStandIn( post ) {
        const canvas = document.createElement( 'canvas' );
        canvas.style.display = 'none';
        const context = canvas.getContext( 'bitmaprenderer' );
        const state = { paused: true, ended: false, muted: false, currentTime: 0, duration: NaN, readyState: 0, caption: '', captions: null };
        const askForPicture = () => {
            const view = canvas.ownerDocument.defaultView;
            if ( !view || view === window ) return;
            post( 'picture', Math.max( 1, Math.round( canvas.clientWidth * view.devicePixelRatio ) ) );
        };
        Object.defineProperties( canvas, {
            paused: { get: () => state.paused },
            ended: { get: () => state.ended },
            duration: { get: () => state.duration },
            readyState: { get: () => state.readyState },
            muted: { get: () => state.muted, set: isMuted => { state.muted = isMuted; post( 'mute', isMuted ); } },
            currentTime: { get: () => state.currentTime, set: time => { state.currentTime = time; post( 'seek', time ); } },
            play: { value: async () => post( 'play' ) },
            pause: { value: () => post( 'pause' ) }
        } );
        return {
            canvas, state, askForPicture,
            receiveState( next, event ) {
                Object.assign( state, next );
                canvas.dispatchEvent( new Event( event ) );
            },
            receivePicture( bitmap ) {
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                context.transferFromImageBitmap( bitmap );
                askForPicture();
            }
        };
    }

    const findLesson = () => {
        for ( const [ frame ] of lessons ) if ( !frame.isConnected ) lessons.delete( frame );
        const ready = [ ...lessons.values() ].filter( lesson => lesson.isReady );
        return ready.find( lesson => lesson === pressed ) ?? ready[ 0 ];
    };
    const findLessonOf = canvas => [ ...lessons.values() ].find( lesson => lesson.canvas === canvas );

    function connect( frame ) {
        const { port1: port, port2 } = new MessageChannel();
        const post = ( type, value ) => port.postMessage( { type, value } );
        lessons.get( frame )?.canvas.remove();
        const lesson = { ...createStandIn( post ), post, isReady: false };
        lessons.set( frame, lesson );
        port.onmessage = ( { data } ) => {
            if ( data.type === 'picture' ) return lesson.receivePicture( data.bitmap );
            if ( data.type === 'open' ) {
                pressed = lesson;
                return miniPlayer.open();
            }
            lesson.receiveState( data.state, data.event );
            if ( lesson.isReady ) return undefined;
            lesson.isReady = true;
            // Outside the element that React fills with the frame.
            return ( frame.closest( '.hotmart_video_player' ) ?? frame ).after( lesson.canvas );
        };
        frame.contentWindow.postMessage( 'infinity-gauntlet-connect', PLAYER_SITE, [ port2 ] );
    }

    // The page parses every message from the player, and this one isn't for it.
    window.addEventListener( 'message', event => {
        if ( event.origin !== PLAYER_SITE || event.data !== 'infinity-gauntlet-hello' ) return;
        event.stopImmediatePropagation();
        const frame = [ ...document.querySelectorAll( 'iframe' ) ].find( ( { contentWindow } ) => contentWindow === event.source );
        if ( frame ) connect( frame );
    }, true );

    const cantrill = {
        name: 'learn.cantrill.io',
        settingKey: CANTRILL_MINI_PLAYER_KEY,
        findVideo: () => findLesson()?.canvas,
        // The button is in the frame, which hotmart-player.js looks after.
        findControls: () => null,
        labelLauncher: label => findLesson()?.post( 'label', label ),
        getCaption: () => findLesson()?.state.caption,
        getCaptionToggle() {
            const lesson = findLesson();
            return lesson?.state.captions && { isOn: lesson.state.captions.isOn, press: () => lesson.post( 'captions' ) };
        },
        onVideoTaken( canvas ) {
            const { askForPicture } = findLessonOf( canvas );
            askForPicture();
            canvas.ownerDocument.defaultView?.addEventListener( 'resize', askForPicture );
        },
        // The next lesson brings a new frame without loading a new page. A lesson can also be only text.
        watchPage( { followPage } ) {
            const observer = new MutationObserver( followPage );
            observer.observe( document.documentElement, { subtree: true, childList: true } );
            return () => {
                observer.disconnect();
                for ( const lesson of lessons.values() ) lesson.post( 'stopPicture' );
            };
        }
    };

    const miniPlayer = globalThis.InfinityGauntletMiniPlayer.addMiniPlayer( cantrill );
    for ( const frame of document.querySelectorAll( `iframe[src^="${PLAYER_SITE}/"]` ) ) connect( frame );
} )();
