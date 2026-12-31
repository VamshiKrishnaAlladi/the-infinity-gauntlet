// Runs in the frame that plays Cantrill's lessons. The frame can't open the mini player, and moving it there would
// restart the lesson, so it stays in the page and sends its picture and state to cantrill-player.js.
( () => {
    'use strict';

    const COURSE_SITE = 'https://learn.cantrill.io';
    if ( location.ancestorOrigins[ 0 ] !== COURSE_SITE ) return;

    const { CANTRILL_MINI_PLAYER_KEY } = globalThis.InfinityGauntletYouTube;
    const { addLauncher } = globalThis.InfinityGauntletMiniPlayer;
    const STATE_EVENTS = [ 'play', 'playing', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'emptied', 'loadedmetadata', 'loadeddata', 'ended' ];
    const findVideo = () => document.querySelector( '.video-js video.vjs-tech' );
    let port = null;
    let video = null;

    // Hotmart keeps its own captions setting and draws its own captions. Video.js has a menu and captions too, but
    // Hotmart hides them, and they can differ from what it shows.
    function getCaptions() {
        const marker = document.querySelector( '[data-testid="subtitle-settings-button"] [data-state]' );
        return marker && { isOn: marker.dataset.state === 'enabled' };
    }

    const getCaption = () => document.querySelector( '[data-testid="subtitle-text"]' )?.textContent.trim() ?? '';

    const press = control => document.querySelector( `[data-testid="${control}"]` )?.click();
    const letPlayerRender = async () => { for ( let turn = 0; turn < 5; turn++ ) await null; };

    // Presses the switch in Hotmart's captions panel, which keeps the chosen language and saves the choice. Its C
    // shortcut only ever switches captions on. The panel closes again before the browser draws it.
    async function toggleCaptions() {
        const isPanelOpen = document.querySelector( '[data-testid="toggle-subtitle-content"]' ) !== null;
        if ( !isPanelOpen ) {
            press( 'settings-close-button' );
            await letPlayerRender();
            press( 'subtitle-settings-button' );
            await letPlayerRender();
        }
        press( 'toggle-subtitle-content' );
        await letPlayerRender();
        if ( !isPanelOpen ) press( 'settings-close-button' );
    }

    function sendState( event = 'timeupdate' ) {
        if ( !video ) return;
        const { paused, ended, muted, currentTime, duration, readyState } = video;
        port?.postMessage( {
            type: 'state', event,
            state: {
                paused, ended, muted, currentTime, duration, readyState,
                caption: getCaption(), captions: getCaptions()
            }
        } );
    }

    // The course page asks for one picture at a time, so a slow window never gets a queue of them.
    const picture = { wantedWidth: null, sentWidth: null, track: null };

    async function sendPicture( source, sourceWidth, sourceHeight ) {
        const width = Math.min( picture.wantedWidth, sourceWidth );
        picture.sentWidth = picture.wantedWidth;
        picture.wantedWidth = null;
        const bitmap = await createImageBitmap( source, {
            resizeWidth: width, resizeHeight: Math.round( width * sourceHeight / sourceWidth ), resizeQuality: 'medium'
        } );
        port.postMessage( { type: 'picture', bitmap }, [ bitmap ] );
    }

    // A hidden page gets no frame callbacks, but a captured track keeps delivering frames.
    async function followPicture() {
        const [ track ] = video.captureStream().getVideoTracks();
        if ( !track ) return;
        picture.track = track;
        const reader = new MediaStreamTrackProcessor( { track } ).readable.getReader();
        for ( ;; ) {
            const { value: frame, done } = await reader.read();
            if ( done ) return;
            try {
                if ( picture.wantedWidth ) await sendPicture( frame, frame.displayWidth, frame.displayHeight );
            } finally {
                frame.close();
            }
        }
    }

    // The course page's last request stays open, for when the next video has loaded.
    function releaseVideo() {
        picture.track?.stop();
        Object.assign( picture, { sentWidth: null, track: null } );
    }

    function stopPicture() {
        releaseVideo();
        picture.wantedWidth = null;
    }

    const reportPictureProblem = error => console.error( 'Infinity Gauntlet: Could not copy the lesson\u2019s picture:', error );

    // A paused video has no new frames, so a first or resized window gets the one that is showing.
    async function handlePictureRequest( width ) {
        picture.wantedWidth = width;
        if ( !video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ) return;
        if ( picture.track?.readyState !== 'live' ) followPicture().catch( reportPictureProblem );
        if ( width !== picture.sentWidth ) await sendPicture( video, video.videoWidth, video.videoHeight );
    }

    const requestPicture = width => handlePictureRequest( width ).catch( reportPictureProblem );

    const commands = {
        play: () => video.play().catch( () => sendState() ),
        pause: () => video.pause(),
        seek: time => { video.currentTime = time; },
        mute: isMuted => { video.muted = isMuted; },
        captions: toggleCaptions,
        picture: requestPicture,
        stopPicture,
        label: text => launcher.setLabel( text )
    };

    function handleVideoEvent( { type } ) {
        if ( type === 'emptied' ) releaseVideo();
        if ( type === 'loadeddata' && picture.wantedWidth ) requestPicture( picture.wantedWidth );
        sendState( type );
    }

    // The player can make its video later than the page, or replace it.
    function followVideo() {
        const next = findVideo();
        if ( next && next !== video ) {
            releaseVideo();
            video = next;
            for ( const name of STATE_EVENTS ) video.addEventListener( name, handleVideoEvent );
            if ( picture.wantedWidth ) requestPicture( picture.wantedWidth );
        }
        sendState();
    }

    window.addEventListener( 'message', event => {
        if ( event.source !== window.parent || event.origin !== COURSE_SITE || event.data !== 'infinity-gauntlet-connect' ) return;
        event.stopImmediatePropagation();
        stopPicture();
        [ port ] = event.ports;
        port.onmessage = ( { data: { type, value } } ) => commands[ type ]( value );
        sendState();
    }, true );

    const launcher = addLauncher( {
        settingKey: CANTRILL_MINI_PLAYER_KEY,
        button: {
            className: '',
            style: 'width:40px;height:40px;padding:0;flex:none;border-radius:50%',
            iconStyle: 'width:22px;height:22px',
            // Beside Hotmart's own small player, which appears later than full screen.
            findNext: controls => [ ...controls.children ].find( item => item.querySelector( '[data-testid="picture-in-picture-control"], [data-testid="fullscreen-control"]' ) )
        },
        findControls: () => document.querySelector( '[data-testid="fullscreen-control"]' )?.parentElement.parentElement
    }, { onPress: () => port?.postMessage( { type: 'open' } ) } );

    new MutationObserver( followVideo ).observe( document.documentElement, {
        subtree: true, childList: true, characterData: true, attributeFilter: [ 'data-state' ]
    } );
    followVideo();
    window.parent.postMessage( 'infinity-gauntlet-hello', COURSE_SITE );
} )();
