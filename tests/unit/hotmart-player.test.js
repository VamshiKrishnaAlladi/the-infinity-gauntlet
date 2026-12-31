const fs = require( 'fs' );
const path = require( 'path' );
require( '../../src/youtube-settings' );
const source = [ 'mini-player.js', 'hotmart-player.js' ]
    .map( file => fs.readFileSync( path.join( __dirname, '../../src', file ), 'utf8' ) ).join( '\n' );

const COURSE_SITE = 'https://learn.cantrill.io';
const BUTTON = '#infinity-mini-player-button';
// Video.js's hidden menu and captions, which Hotmart leaves on in the first language.
const HIDDEN_CAPTIONS = `<div class="vjs-text-track-display"><div class="vjs-text-track-cue">Hidden</div></div>
    <div class="vjs-subs-caps-button"><ul><li class="vjs-menu-item">captions off</li>
    <li class="vjs-menu-item vjs-subtitles-menu-item vjs-selected"><span class="vjs-menu-item-text">Arabic</span></li></ul></div>`;
const CAPTIONS_BUTTON = '<button data-testid="subtitle-settings-button"><svg></svg><div data-state="disabled"></div></button>';

describe( 'Cantrill mini player, in the frame that plays the lesson', () => {
    let port;
    let observers;
    let frames;
    const flush = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };
    const changePage = () => { for ( const notice of [ ...observers.keys() ] ) notice(); };
    const launcher = () => document.querySelector( BUTTON );
    const sent = type => port.postMessage.mock.calls.map( ( [ message ] ) => message ).filter( message => message.type === type );
    const lastState = () => sent( 'state' ).at( -1 );
    const command = async ( type, value ) => { port.onmessage( { data: { type, value } } ); await flush(); };

    function receive( overrides = {} ) {
        const event = Object.assign( new Event( 'message' ), {
            source: window.parent, origin: COURSE_SITE, data: 'infinity-gauntlet-connect', ports: [ port ], ...overrides
        } );
        jest.spyOn( event, 'stopImmediatePropagation' );
        window.dispatchEvent( event );
        return event;
    }

    // Each track gives the frames pushed for it, and ends when it is stopped.
    function createTrack() {
        const track = { readyState: 'live', frames: [], waiting: null, stop: jest.fn() };
        track.push = async frame => { track.waiting?.( { value: frame, done: false } ); await flush(); };
        track.stop.mockImplementation( () => { track.readyState = 'ended'; track.waiting?.( { done: true } ); } );
        frames.push( track );
        return track;
    }

    function addVideo() {
        const player = document.querySelector( '.video-js' );
        player.querySelector( 'video' )?.remove();
        const video = document.createElement( 'video' );
        video.className = 'vjs-tech';
        const values = { paused: false, ended: false, duration: 100, readyState: 4, videoWidth: 1920, videoHeight: 1080 };
        for ( const [ name, value ] of Object.entries( values ) ) Object.defineProperty( video, name, { writable: true, value } );
        video.play = jest.fn().mockResolvedValue();
        video.pause = jest.fn();
        video.captureStream = jest.fn( () => ( { getVideoTracks: () => [ createTrack() ] } ) );
        player.append( video );
        return video;
    }

    async function loadPage() {
        window.eval( source );
        await flush();
    }

    beforeEach( () => {
        document.body.innerHTML = `<div class="video-js"></div>${HIDDEN_CAPTIONS}
            <div class="controls"><span><button data-testid="play-control"></button></span><span class="full"><button data-testid="fullscreen-control"></button></span></div>`;
        Object.defineProperty( window.location, 'ancestorOrigins', { configurable: true, value: [ COURSE_SITE ] } );
        port = { postMessage: jest.fn() };
        frames = [];
        observers = new Map();
        jest.spyOn( window, 'addEventListener' );
        jest.spyOn( window, 'postMessage' ).mockImplementation( () => { } );
        jest.spyOn( window, 'MutationObserver' ).mockImplementation( notice => ( {
            observe: ( _, options ) => observers.set( notice, options ), disconnect: () => observers.delete( notice )
        } ) );
        window.createImageBitmap = jest.fn( async ( _, size ) => size );
        window.MediaStreamTrackProcessor = function( { track } ) {
            this.readable = { getReader: () => ( { read: () => new Promise( resolve => { track.waiting = resolve; } ) } ) };
        };
        chrome.storage.sync.get.mockResolvedValue( {} );
    } );

    afterEach( () => {
        for ( const [ type, listener, options ] of window.addEventListener.mock.calls ) window.removeEventListener( type, listener, options );
        window.addEventListener.mockRestore();
        window.postMessage.mockRestore();
        window.MutationObserver.mockRestore();
        delete window.createImageBitmap;
        delete window.MediaStreamTrackProcessor;
        delete window.location.ancestorOrigins;
        document.body.innerHTML = '';
    } );

    it( 'should do nothing when another site shows the player', async () => {
        Object.defineProperty( window.location, 'ancestorOrigins', { configurable: true, value: [ 'https://other.example' ] } );
        addVideo();
        await loadPage();
        expect( launcher() ).toBeNull();
        expect( window.postMessage ).not.toHaveBeenCalled();
    } );

    it( 'should greet only the course site, and accept a port only from it', async () => {
        addVideo();
        await loadPage();
        expect( window.postMessage ).toHaveBeenCalledWith( 'infinity-gauntlet-hello', COURSE_SITE );
        for ( const wrong of [ { origin: 'https://other.example' }, { source: null }, { data: '{}' } ] ) {
            expect( receive( wrong ).stopImmediatePropagation ).not.toHaveBeenCalled();
        }
        expect( port.postMessage ).not.toHaveBeenCalled();
        expect( receive().stopImmediatePropagation ).toHaveBeenCalled();
        expect( lastState().state ).toMatchObject( { paused: false, duration: 100, readyState: 4 } );
    } );

    describe( 'button', () => {
        it( 'should sit before Hotmart\u2019s own small player or full screen, and ask the page to open', async () => {
            addVideo();
            await loadPage();
            receive();
            expect( launcher().nextElementSibling.className ).toBe( 'full' );
            launcher().click();
            expect( sent( 'open' ) ).toHaveLength( 1 );
            await command( 'label', 'Focus mini player' );
            expect( [ launcher().title, launcher().getAttribute( 'aria-label' ) ] ).toEqual( [ 'Focus mini player', 'Focus mini player' ] );
        } );

        it( 'should follow its own switch', async () => {
            addVideo();
            await loadPage();
            const emit = changes => { for ( const [ listener ] of chrome.storage.onChanged.addListener.mock.calls ) listener( changes, 'sync' ); };
            emit( { linkedinLearningMiniPlayer: { newValue: false } } );
            expect( launcher() ).not.toBeNull();
            emit( { cantrillMiniPlayer: { newValue: false } } );
            expect( launcher() ).toBeNull();
        } );
    } );

    it( 'should do what the mini player asks, and report the video\u2019s events', async () => {
        const video = addVideo();
        await loadPage();
        receive();
        await command( 'play' );
        await command( 'pause' );
        await command( 'seek', 42 );
        await command( 'mute', true );
        expect( [ video.play.mock.calls.length, video.pause.mock.calls.length, video.currentTime, video.muted ] ).toEqual( [ 1, 1, 42, true ] );
        video.ended = true;
        video.dispatchEvent( new Event( 'ended' ) );
        expect( lastState() ).toMatchObject( { event: 'ended', state: { ended: true, currentTime: 42, muted: true } } );
    } );

    it( 'should report again when the browser refuses to play', async () => {
        const video = addVideo();
        await loadPage();
        receive();
        video.play.mockRejectedValue( new Error( 'NotAllowedError' ) );
        port.postMessage.mockClear();
        await command( 'play' );
        expect( sent( 'state' ) ).toHaveLength( 1 );
    } );

    describe( 'captions', () => {
        const captions = () => lastState().state;
        const showCaption = text => {
            document.querySelector( '[data-testid="subtitle-text"]' )?.remove();
            document.querySelector( '.video-js' ).insertAdjacentHTML( 'beforeend', `<pre data-testid="subtitle-text">${text}</pre>` );
            changePage();
        };

        beforeEach( async () => {
            addVideo();
            await loadPage();
            receive();
        } );

        it( 'should offer none for a lesson without the player\u2019s captions button', () => {
            expect( captions() ).toMatchObject( { caption: '', captions: null } );
        } );

        it( 'should follow the player\u2019s own setting and text, not the hidden Video.js ones', () => {
            document.querySelector( '.controls' ).insertAdjacentHTML( 'beforeend', CAPTIONS_BUTTON );
            changePage();
            expect( captions() ).toMatchObject( { caption: '', captions: { isOn: false } } );
            document.querySelector( '[data-state]' ).dataset.state = 'enabled';
            showCaption( ' Hello\nthere ' );
            expect( captions() ).toMatchObject( { caption: 'Hello\nthere', captions: { isOn: true } } );
        } );

        it( 'should notice new text and a changed setting at once, also while paused', () => {
            expect( [ ...observers.values() ] ).toContainEqual(
                { subtree: true, childList: true, characterData: true, attributeFilter: [ 'data-state' ] }
            );
        } );

        describe( 'switch', () => {
            const marker = () => document.querySelector( '[data-state]' ).dataset;
            const panel = () => document.querySelector( '.panel' );

            // Like Hotmart's, the panel is drawn a moment after a press, and the captions button closes an open one.
            function addPanel( content = '<div data-testid="toggle-subtitle-content"></div>' ) {
                document.body.insertAdjacentHTML( 'beforeend', `<div class="panel">${content}<button data-testid="settings-close-button"></button></div>` );
                panel().querySelector( '[data-testid="settings-close-button"]' ).addEventListener( 'click', () => panel().remove() );
                panel().querySelector( '[data-testid="toggle-subtitle-content"]' )?.addEventListener( 'click', () => {
                    marker().state = marker().state === 'enabled' ? 'disabled' : 'enabled';
                } );
            }

            beforeEach( () => {
                document.querySelector( '.controls' ).insertAdjacentHTML( 'beforeend', CAPTIONS_BUTTON );
                document.querySelector( '[data-testid="subtitle-settings-button"]' ).addEventListener( 'click', () => {
                    Promise.resolve().then( () => ( panel() ? panel().remove() : addPanel() ) );
                } );
            } );

            it( 'should press the one in the player\u2019s captions panel and close the panel again', async () => {
                await command( 'captions' );
                expect( [ marker().state, panel() ] ).toEqual( [ 'enabled', null ] );
                await command( 'captions' );
                expect( [ marker().state, panel() ] ).toEqual( [ 'disabled', null ] );
            } );

            it( 'should leave the panel open when the viewer has it open', async () => {
                addPanel();
                await command( 'captions' );
                expect( marker().state ).toBe( 'enabled' );
                expect( panel() ).not.toBeNull();
            } );

            it( 'should get past another open panel, such as the languages', async () => {
                addPanel( '<div>Languages</div>' );
                await command( 'captions' );
                expect( [ marker().state, panel() ] ).toEqual( [ 'enabled', null ] );
            } );
        } );
    } );

    describe( 'picture', () => {
        const videoFrame = () => ( { displayWidth: 1920, displayHeight: 1080, close: jest.fn() } );

        beforeEach( async () => {
            addVideo();
            await loadPage();
            receive();
        } );

        it( 'should send the picture that shows at once, then one for each request', async () => {
            await command( 'picture', 800 );
            expect( sent( 'picture' ) ).toEqual( [ { type: 'picture', bitmap: { resizeWidth: 800, resizeHeight: 450, resizeQuality: 'medium' } } ] );
            const unwanted = videoFrame();
            await frames[ 0 ].push( unwanted );
            expect( sent( 'picture' ) ).toHaveLength( 1 );
            expect( unwanted.close ).toHaveBeenCalled();
            await command( 'picture', 800 );
            expect( sent( 'picture' ) ).toHaveLength( 1 );
            await frames[ 0 ].push( videoFrame() );
            expect( sent( 'picture' ) ).toHaveLength( 2 );
            expect( frames ).toHaveLength( 1 );
        } );

        it( 'should never make the picture larger than the video', async () => {
            await command( 'picture', 4000 );
            expect( sent( 'picture' )[ 0 ].bitmap ).toMatchObject( { resizeWidth: 1920, resizeHeight: 1080 } );
        } );

        it( 'should stop copying when the mini player closes', async () => {
            await command( 'picture', 800 );
            await command( 'stopPicture' );
            expect( frames[ 0 ].stop ).toHaveBeenCalled();
        } );

        it( 'should answer a request once the next video has loaded', async () => {
            await command( 'picture', 800 );
            await command( 'picture', 800 );
            const next = addVideo();
            next.readyState = 0;
            changePage();
            await flush();
            expect( sent( 'picture' ) ).toHaveLength( 1 );
            next.readyState = 4;
            next.dispatchEvent( new Event( 'loadeddata' ) );
            await flush();
            expect( sent( 'picture' ) ).toHaveLength( 2 );
            expect( frames.map( ( { readyState } ) => readyState ) ).toEqual( [ 'ended', 'live' ] );
        } );
    } );
} );
