const fs = require( 'fs' );
const path = require( 'path' );
require( '../../src/youtube-settings' );
const source = [ 'mini-player.js', 'cantrill-player.js' ]
    .map( file => fs.readFileSync( path.join( __dirname, '../../src', file ), 'utf8' ) ).join( '\n' );

const PLAYER_SITE = 'https://player.hotmart.com';

describe( 'Cantrill mini player, in the course page', () => {
    let pip;
    let observers;
    let drawPicture;
    const flush = async () => { for ( let turn = 0; turn < 8; turn++ ) await Promise.resolve(); };
    const changePage = () => { for ( const notice of [ ...observers ] ) notice(); };
    const inWindow = selector => pip.document.querySelector( selector );

    // The frame's side of the connection, as hotmart-player.js keeps it.
    function connectFrame( frame ) {
        const [ message, target, [ port ] ] = frame.contentWindow.postMessage.mock.calls.at( -1 );
        const receive = data => port.partner.onmessage( { data } );
        const state = { paused: false, ended: false, muted: false, currentTime: 5, duration: 100, readyState: 4, caption: '', captions: null };
        return {
            message, target, state, receive,
            sendState: ( changes = {}, event = 'timeupdate' ) => receive( { type: 'state', event, state: Object.assign( state, changes ) } ),
            asked: type => port.partner.postMessage.mock.calls.map( ( [ sent ] ) => sent ).filter( sent => sent.type === type ).map( ( { value } ) => value )
        };
    }

    function showLesson( id = 1 ) {
        document.querySelector( '.lesson' ).innerHTML = `<div class="hotmart_video_player"><iframe src="${PLAYER_SITE}/embed/${id}"></iframe></div>`;
        const frame = document.querySelector( 'iframe' );
        Object.defineProperty( frame, 'contentWindow', { value: { postMessage: jest.fn() } } );
        return frame;
    }

    function greet( frame, overrides = {} ) {
        const event = Object.assign( new Event( 'message' ), {
            source: frame.contentWindow, origin: PLAYER_SITE, data: 'infinity-gauntlet-hello', ...overrides
        } );
        jest.spyOn( event, 'stopImmediatePropagation' );
        window.dispatchEvent( event );
        return event;
    }

    async function startLesson( id ) {
        const frame = showLesson( id );
        greet( frame );
        const player = connectFrame( frame );
        player.sendState();
        changePage();
        await flush();
        return player;
    }

    const open = async player => { player.receive( { type: 'open' } ); await flush(); };

    beforeEach( async () => {
        jest.useFakeTimers();
        document.body.innerHTML = '<div class="lesson"></div>';
        pip = new EventTarget();
        pip.document = document.implementation.createHTMLDocument();
        Object.defineProperty( pip.document, 'defaultView', { value: pip } );
        Object.assign( pip, { closed: false, devicePixelRatio: 2, focus: jest.fn() } );
        pip.close = jest.fn( () => {
            pip.closed = true;
            pip.dispatchEvent( new Event( 'pagehide' ) );
        } );
        window.documentPictureInPicture = { requestWindow: jest.fn().mockResolvedValue( pip ) };
        window.MessageChannel = function() {
            this.port1 = { postMessage: jest.fn() };
            this.port2 = { partner: this.port1 };
        };
        drawPicture = jest.fn();
        jest.spyOn( HTMLCanvasElement.prototype, 'getContext' ).mockReturnValue( { transferFromImageBitmap: drawPicture } );
        jest.spyOn( window, 'addEventListener' );
        chrome.storage.sync.get.mockResolvedValue( {} );
        chrome.storage.local.get.mockResolvedValue( {} );
        observers = new Set();
        jest.spyOn( window, 'MutationObserver' ).mockImplementation( notice => ( {
            observe: () => observers.add( notice ), disconnect: () => observers.delete( notice )
        } ) );
        window.eval( source );
        await flush();
    } );

    afterEach( () => {
        if ( !pip.closed ) pip.close();
        for ( const [ type, listener, options ] of window.addEventListener.mock.calls ) window.removeEventListener( type, listener, options );
        window.addEventListener.mockRestore();
        window.MutationObserver.mockRestore();
        HTMLCanvasElement.prototype.getContext.mockRestore();
        jest.useRealTimers();
        delete window.documentPictureInPicture;
        delete window.MessageChannel;
        document.body.innerHTML = '';
    } );

    it( 'should connect only to a Hotmart frame on the page, and hide only its own message from the page', () => {
        const frame = showLesson();
        for ( const other of [ { origin: 'https://other.example' }, { data: '{"event":"PLAY"}' } ] ) {
            expect( greet( frame, other ).stopImmediatePropagation ).not.toHaveBeenCalled();
        }
        greet( frame, { source: null } );
        expect( frame.contentWindow.postMessage ).not.toHaveBeenCalled();
        expect( greet( frame ).stopImmediatePropagation ).toHaveBeenCalled();
        expect( connectFrame( frame ) ).toMatchObject( { message: 'infinity-gauntlet-connect', target: PLAYER_SITE } );
    } );

    it( 'should keep the lesson\u2019s frame in the page and show its picture in the window', async () => {
        const player = await startLesson();
        const canvas = document.querySelector( '.hotmart_video_player + canvas' );
        expect( canvas.style.display ).toBe( 'none' );
        Object.defineProperty( canvas, 'clientWidth', { value: 400 } );
        await open( player );
        expect( document.querySelector( 'iframe' ) ).not.toBeNull();
        expect( inWindow( 'canvas' ) ).toBe( canvas );
        expect( pip.document.title ).toBe( 'learn.cantrill.io \u00b7 Mini player' );
        expect( player.asked( 'picture' ) ).toEqual( [ 800 ] );
        const bitmap = { width: 800, height: 450 };
        player.receive( { type: 'picture', bitmap } );
        expect( drawPicture ).toHaveBeenCalledWith( bitmap );
        expect( [ canvas.width, canvas.height ] ).toEqual( [ 800, 450 ] );
        expect( player.asked( 'picture' ) ).toEqual( [ 800, 800 ] );
    } );

    it( 'should control the lesson in its frame and follow it', async () => {
        const player = await startLesson();
        await open( player );
        expect( inWindow( '.time' ).textContent ).toBe( '0:05 / 1:40' );
        inWindow( '[aria-label="Pause"]' ).click();
        expect( player.asked( 'pause' ) ).toHaveLength( 1 );
        player.sendState( { paused: true }, 'pause' );
        const playsBefore = player.asked( 'play' ).length;
        inWindow( '[aria-label="Play"]' ).click();
        expect( player.asked( 'play' ) ).toHaveLength( playsBefore + 1 );
        inWindow( '[aria-label="Mute"]' ).click();
        expect( player.asked( 'mute' ) ).toEqual( [ true ] );
        player.sendState( { currentTime: 30 } );
        expect( inWindow( '.time' ).textContent ).toBe( '0:30 / 1:40' );
        inWindow( 'canvas' ).currentTime = 40;
        expect( player.asked( 'seek' ) ).toEqual( [ 40 ] );
    } );

    it( 'should show the lesson\u2019s captions and switch them in the frame', async () => {
        const player = await startLesson();
        await open( player );
        expect( inWindow( '.captions-toggle' ).hidden ).toBe( true );
        player.sendState( { caption: 'Hello', captions: { isOn: true } } );
        expect( inWindow( '.caption' ).textContent ).toBe( 'Hello' );
        expect( inWindow( '.captions-toggle' ).getAttribute( 'aria-pressed' ) ).toBe( 'true' );
        inWindow( '.captions-toggle' ).click();
        expect( player.asked( 'captions' ) ).toHaveLength( 1 );
    } );

    it( 'should show the next lesson in the same window', async () => {
        await open( await startLesson( 1 ) );
        const next = await startLesson( 2 );
        expect( pip.document.querySelectorAll( 'canvas' ) ).toHaveLength( 1 );
        expect( next.asked( 'picture' ) ).toHaveLength( 1 );
        expect( next.asked( 'label' ) ).toContain( 'Focus mini player' );
        next.sendState( { currentTime: 9 } );
        expect( inWindow( '.time' ).textContent ).toBe( '0:09 / 1:40' );
        expect( pip.close ).not.toHaveBeenCalled();
    } );

    it( 'should close when the next lesson is only text', async () => {
        await open( await startLesson() );
        document.querySelector( '.lesson' ).innerHTML = '<p>Read this.</p>';
        changePage();
        jest.advanceTimersByTime( 10000 );
        expect( pip.close ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'should stop the picture but not the lesson when the window closes', async () => {
        const player = await startLesson();
        await open( player );
        pip.close();
        expect( player.asked( 'stopPicture' ) ).toHaveLength( 1 );
        expect( player.asked( 'pause' ) ).toHaveLength( 0 );
        expect( player.asked( 'label' ).at( -1 ) ).toBe( 'Open mini player' );
        expect( document.querySelectorAll( 'canvas' ) ).toHaveLength( 1 );
    } );

    it( 'should close when it is switched off', async () => {
        const player = await startLesson();
        await open( player );
        for ( const [ listener ] of chrome.storage.onChanged.addListener.mock.calls ) listener( { cantrillMiniPlayer: { newValue: false } }, 'sync' );
        expect( pip.close ).toHaveBeenCalled();
    } );
} );
