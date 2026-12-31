const fs = require( 'fs' );
const path = require( 'path' );
require( '../../src/youtube-settings' );
const source = [ 'mini-player.js', 'caption-menu.js', 'linkedin-player.js' ]
    .map( file => fs.readFileSync( path.join( __dirname, '../../src', file ), 'utf8' ) ).join( '\n' );

const BUTTON = '#infinity-mini-player-button';

describe( 'LinkedIn Learning mini player', () => {
    let pip;
    let observers;
    const flush = async () => { for ( let turn = 0; turn < 8; turn++ ) await Promise.resolve(); };
    const changePage = () => { for ( const notice of [ ...observers ] ) notice(); };
    const launcher = () => document.querySelector( BUTTON );
    const lesson = () => document.querySelector( '.lesson' );
    const inWindow = selector => pip.document.querySelector( selector );
    const open = async () => { launcher().click(); await flush(); };
    const emitSetting = changes => {
        for ( const [ listener ] of chrome.storage.onChanged.addListener.mock.calls ) listener( changes, 'sync' );
    };

    function createPlayer( { isPlaying = true } = {} ) {
        const player = document.createElement( 'div' );
        player.className = 'media-player__player video-js';
        player.innerHTML = '<video class="vjs-tech"></video><div class="vjs-text-track-display"></div><div class="vjs-control-bar"><button class="vjs-play-control"></button><button class="vjs-fullscreen-control"></button></div>';
        const video = player.querySelector( 'video' );
        Object.defineProperty( video, 'paused', { configurable: true, writable: true, value: !isPlaying } );
        Object.defineProperty( video, 'duration', { configurable: true, writable: true, value: 60 } );
        video.play = jest.fn( async () => { video.paused = false; } );
        video.pause = jest.fn( () => { video.paused = true; } );
        return { player, video };
    }

    function showLesson( options ) {
        const { player, video } = createPlayer( options );
        lesson().replaceChildren( player );
        changePage();
        return video;
    }

    async function loadPage( address = '/learning/a-course/a-lesson' ) {
        history.replaceState( null, '', address );
        window.eval( source );
        await flush();
    }

    beforeEach( () => {
        jest.useFakeTimers();
        document.body.innerHTML = '<div class="lesson"></div>';
        pip = new EventTarget();
        pip.document = document.implementation.createHTMLDocument();
        pip.closed = false;
        pip.focus = jest.fn();
        pip.close = jest.fn( () => {
            pip.closed = true;
            pip.dispatchEvent( new Event( 'pagehide' ) );
        } );
        window.documentPictureInPicture = { requestWindow: jest.fn().mockResolvedValue( pip ) };
        chrome.storage.sync.get.mockResolvedValue( {} );
        chrome.storage.local.get.mockResolvedValue( {} );
        observers = new Set();
        jest.spyOn( window, 'MutationObserver' ).mockImplementation( notice => ( {
            observe: () => observers.add( notice ),
            disconnect: () => observers.delete( notice )
        } ) );
    } );

    afterEach( () => {
        if ( !pip.closed ) pip.close();
        window.MutationObserver.mockRestore();
        jest.useRealTimers();
        delete window.documentPictureInPicture;
        document.body.innerHTML = '';
    } );

    it( 'should add one button beside full screen once the player appears', async () => {
        await loadPage();
        expect( launcher() ).toBeNull();
        showLesson();
        changePage();
        expect( document.querySelectorAll( BUTTON ) ).toHaveLength( 1 );
        expect( launcher().nextElementSibling.className ).toBe( 'vjs-fullscreen-control' );
    } );

    it( 'should stay off LinkedIn pages outside Learning', async () => {
        await loadPage( '/feed/' );
        showLesson();
        expect( launcher() ).toBeNull();
    } );

    it.each( [
        [ 'its own switch', { linkedinLearningMiniPlayer: { newValue: false } } ],
        [ 'the Video tool', { 'toolEnabled:youtube': { newValue: false } } ]
    ] )( 'should be switched off by %s, and give the video back', async ( _, changes ) => {
        await loadPage();
        const video = showLesson();
        await open();
        emitSetting( changes );
        expect( pip.close ).toHaveBeenCalled();
        expect( document.querySelector( 'video' ) ).toBe( video );
        expect( launcher() ).toBeNull();
    } );

    it( 'should not follow the YouTube button\u2019s switch', async () => {
        await loadPage();
        showLesson();
        emitSetting( { youtubeMiniPlayer: { newValue: false } } );
        expect( launcher() ).not.toBeNull();
    } );

    it( 'should move the video to the window and back to its place', async () => {
        await loadPage();
        const video = showLesson();
        await open();
        expect( inWindow( 'video' ) ).toBe( video );
        expect( pip.document.title ).toBe( 'LinkedIn Learning \u00b7 Mini player' );
        pip.close();
        expect( document.querySelector( '.video-js' ).firstElementChild ).toBe( video );
        expect( launcher().title ).toBe( 'Open mini player' );
    } );

    it( 'should show the page\u2019s captions while they are on', async () => {
        await loadPage();
        showLesson();
        await open();
        expect( inWindow( '.caption' ).hidden ).toBe( true );
        const display = document.querySelector( '.vjs-text-track-display' );
        display.innerHTML = '<div class="vjs-text-track-cue"><div>Hello</div></div><div class="vjs-text-track-cue"><div>there</div></div>';
        changePage();
        expect( inWindow( '.caption' ).hidden ).toBe( false );
        expect( inWindow( '.caption' ).textContent ).toBe( 'Hello\nthere' );
        display.innerHTML = '';
        changePage();
        expect( inWindow( '.caption' ).hidden ).toBe( true );
    } );

    describe( 'captions button', () => {
        const toggle = () => inWindow( '.captions-toggle' );
        const isOn = () => toggle().getAttribute( 'aria-pressed' );
        const addControl = html => {
            document.querySelector( '.vjs-control-bar' ).insertAdjacentHTML( 'beforeend', html );
            return document.querySelector( '.vjs-control-bar' ).lastElementChild;
        };

        // Selecting an item moves the mark and the on state, as in LinkedIn's own player.
        function addMenu( ...languages ) {
            const menu = addControl( `<div class="vjs-captions-menu-toggle"><button></button><ul>${[ 'Off', ...languages ].map( label =>
                `<li class="vjs-menu-item"><span class="vjs-menu-item-text">${label}</span></li>` ).join( '' )}</ul></div>` );
            const items = [ ...menu.querySelectorAll( 'li' ) ];
            for ( const item of items ) item.addEventListener( 'click', () => {
                for ( const other of items ) other.classList.toggle( 'vjs-selected', other === item );
                menu.classList.toggle( 'vjs-captions-active', item !== items[ 0 ] );
                changePage();
            } );
            changePage();
            return { choose: label => items.find( item => item.textContent === label ).click(), selected: () => menu.querySelector( '.vjs-selected' )?.textContent };
        }

        beforeEach( async () => {
            await loadPage();
            showLesson();
            await open();
        } );

        afterEach( () => { document.documentElement.lang = ''; } );

        it( 'should be hidden when the page has no captions button, or hides it', () => {
            expect( toggle().hidden ).toBe( true );
            const pageToggle = addControl( '<button class="vjs-captions-toggle vjs-hidden"></button>' );
            changePage();
            expect( toggle().hidden ).toBe( true );
            pageToggle.classList.remove( 'vjs-hidden' );
            changePage();
            expect( toggle().hidden ).toBe( false );
        } );

        it( 'should press the page\u2019s button and follow it, also into the next lesson', () => {
            const pageToggle = addControl( '<button class="vjs-captions-toggle"></button>' );
            pageToggle.addEventListener( 'click', () => { pageToggle.classList.toggle( 'vjs-captions-active' ); changePage(); } );
            changePage();
            expect( isOn() ).toBe( 'false' );
            toggle().click();
            expect( pageToggle.classList.contains( 'vjs-captions-active' ) ).toBe( true );
            expect( isOn() ).toBe( 'true' );
            pageToggle.click();
            expect( isOn() ).toBe( 'false' );
            showLesson();
            expect( toggle().hidden ).toBe( true );
            addControl( '<button class="vjs-captions-toggle vjs-captions-active"></button>' );
            changePage();
            expect( [ toggle().hidden, isOn() ] ).toEqual( [ false, 'true' ] );
        } );

        it( 'should choose "Off" and the last language in the signed-in page\u2019s menu', () => {
            const menu = addMenu( 'Deutsch', 'English', 'Espa\u00f1ol' );
            menu.choose( 'Espa\u00f1ol' );
            expect( isOn() ).toBe( 'true' );
            toggle().click();
            expect( [ menu.selected(), isOn() ] ).toEqual( [ 'Off', 'false' ] );
            toggle().click();
            expect( [ menu.selected(), isOn() ] ).toEqual( [ 'Espa\u00f1ol', 'true' ] );
        } );

        it.each( [
            [ 'en_US', 'English (auto-generated)' ], [ 'es', 'Espa\u00f1ol' ], [ '', 'English (auto-generated)' ], [ 'ja', 'Deutsch' ]
        ] )( 'should start with the page\u2019s language, else the first: %s', ( lang, expected ) => {
            document.documentElement.lang = lang;
            const menu = addMenu( 'Deutsch', 'English (auto-generated)', 'Espa\u00f1ol' );
            toggle().click();
            expect( menu.selected() ).toBe( expected );
        } );

        it( 'should be hidden when the menu has no language', () => {
            addMenu();
            expect( toggle().hidden ).toBe( true );
        } );
    } );

    it( 'should move captions on with the time of a video that was moved, also once it is back', async () => {
        window.eval( fs.readFileSync( path.join( __dirname, '../../src/linkedin-captions.js' ), 'utf8' ) );
        await loadPage();
        const video = showLesson();
        const createTrack = ( mode, kind = 'captions' ) => ( { mode, kind, stopTracking: jest.fn(), timeupdateHandler: jest.fn() } );
        const [ shown, off, data ] = [ createTrack( 'showing' ), createTrack( 'disabled' ), createTrack( 'hidden', 'metadata' ) ];
        document.querySelector( '.video-js' ).player = { textTracks: () => ( { 0: shown, 1: off, 2: { mode: 'showing', kind: 'captions' }, 3: data, length: 4 } ) };
        const passTime = () => video.dispatchEvent( new Event( 'timeupdate' ) );
        passTime();
        expect( shown.timeupdateHandler ).not.toHaveBeenCalled();
        await open();
        expect( shown.timeupdateHandler ).toHaveBeenCalledTimes( 1 );
        passTime();
        expect( shown.timeupdateHandler ).toHaveBeenCalledTimes( 2 );
        pip.close();
        passTime();
        expect( shown.timeupdateHandler ).toHaveBeenCalledTimes( 3 );
        expect( shown.stopTracking ).toHaveBeenCalledTimes( 3 );
        expect( off.timeupdateHandler ).not.toHaveBeenCalled();
        expect( data.timeupdateHandler ).not.toHaveBeenCalled();
    } );

    describe( 'when LinkedIn shows its streaming data as captions', () => {
        const track = ( kind, mode, text ) => ( { kind, mode, text } );
        let tracks;
        let display;

        // Draws the first showing track of any kind, as LinkedIn's own player does.
        function addDisplay() {
            const element = document.querySelector( '.vjs-text-track-display' );
            display = {
                updateForTrack( shown ) {
                    element.innerHTML = [ shown ].flat().map( ( { text } ) => `<div class="vjs-text-track-cue">${text}</div>` ).join( '' );
                },
                updateDisplay() {
                    element.innerHTML = '';
                    const shown = tracks.find( ( { mode } ) => mode === 'showing' );
                    if ( shown ) this.updateForTrack( shown );
                    changePage();
                }
            };
            document.querySelector( '.video-js' ).player = { textTracks: () => tracks, getChild: name => ( name === 'textTrackDisplay' ? display : null ) };
            display.updateDisplay();
        }

        const shownText = () => [ document.querySelector( '.vjs-text-track-display' ).textContent, inWindow( '.caption' ).textContent ];

        beforeAll( () => window.eval( fs.readFileSync( path.join( __dirname, '../../src/linkedin-captions.js' ), 'utf8' ) ) );

        beforeEach( async () => {
            tracks = [ track( 'metadata', 'showing', '{"bandwidth":1}' ), track( 'captions', 'disabled', 'Hello' ) ];
            await loadPage();
            showLesson( { isPlaying: false } );
            addDisplay();
            expect( document.querySelector( '.vjs-text-track-display' ).textContent ).toBe( '{"bandwidth":1}' );
            await open();
        } );

        it( 'should show it neither on the page nor in the window, even while paused', () => {
            expect( shownText() ).toEqual( [ '', '' ] );
        } );

        it.each( [ 'captions', 'subtitles' ] )( 'should show the %s that are on instead', kind => {
            tracks[ 1 ] = track( kind, 'showing', 'Hello' );
            display.updateDisplay();
            expect( shownText() ).toEqual( [ 'Hello', 'Hello' ] );
        } );

        it( 'should leave the tracks\u2019 modes and other drawing alone', () => {
            expect( tracks.map( ( { mode } ) => mode ) ).toEqual( [ 'showing', 'disabled' ] );
            tracks = [ track( 'descriptions', 'showing', 'A chart' ) ];
            display.updateDisplay();
            expect( document.querySelector( '.vjs-text-track-display' ).textContent ).toBe( 'A chart' );
        } );
    } );

    describe( 'when LinkedIn pauses videos on a hidden page', () => {
        let video;
        let audit;
        const passTime = () => video.dispatchEvent( new Event( 'timeupdate' ) );
        const addPlugin = ( { isOn = true } = {} ) => {
            const plugin = { isHidden: true, _shouldPause() { return this.isHidden; } };
            document.querySelector( '.video-js' ).player = { usingPlugin: name => isOn && name === 'playbackAudit', playbackAudit: jest.fn( () => plugin ) };
            return plugin;
        };

        beforeAll( () => window.eval( fs.readFileSync( path.join( __dirname, '../../src/linkedin-background-play.js' ), 'utf8' ) ) );

        beforeEach( async () => {
            await loadPage();
            video = showLesson();
            audit = addPlugin();
            await open();
            window.documentPictureInPicture.window = pip;
        } );

        it( 'should stop that pause only while the mini player is open', () => {
            passTime();
            expect( audit._shouldPause() ).toBe( false );
            window.documentPictureInPicture.window = null;
            expect( audit._shouldPause() ).toBe( true );
            audit.isHidden = false;
            expect( audit._shouldPause() ).toBe( false );
        } );

        it( 'should override each plugin once, including the next lesson\u2019s', () => {
            passTime();
            const overridden = audit._shouldPause;
            passTime();
            expect( audit._shouldPause ).toBe( overridden );
            video = showLesson();
            const next = addPlugin();
            passTime();
            expect( next._shouldPause() ).toBe( false );
        } );

        it( 'should not switch the plugin on, or play or pause anything itself', () => {
            addPlugin( { isOn: false } );
            video.play.mockClear();
            video.pause.mockClear();
            passTime();
            expect( document.querySelector( '.video-js' ).player.playbackAudit ).not.toHaveBeenCalled();
            expect( video.play ).not.toHaveBeenCalled();
            expect( video.pause ).not.toHaveBeenCalled();
        } );

        // LinkedIn's "visibilityMonitor" acts on "playing", before any time passes.
        describe( 'at once, because the sound is off', () => {
            let monitor;
            const startPlaying = () => { for ( const name of [ 'play', 'playing' ] ) video.dispatchEvent( new Event( name ) ); };

            function addMonitor( { isMuted = true } = {} ) {
                monitor = { hasPaused: false, isMuted: () => isMuted, checkPlayback() { if ( this.isMuted() ) this.hasPaused = true; } };
                const plugin = monitor;
                document.querySelector( '.video-js' ).player = { usingPlugin: name => name === 'visibilityMonitor', visibilityMonitor: () => plugin };
                video.addEventListener( 'playing', () => plugin.checkPlayback() );
            }

            it( 'should stop that pause only while the mini player is open', () => {
                addMonitor();
                startPlaying();
                expect( monitor.hasPaused ).toBe( false );
                window.documentPictureInPicture.window = null;
                startPlaying();
                expect( monitor.hasPaused ).toBe( true );
            } );

            it( 'should stop it for the next lesson\u2019s player too', () => {
                video = showLesson();
                addMonitor();
                startPlaying();
                expect( monitor.hasPaused ).toBe( false );
            } );

            it( 'should leave a video with sound to LinkedIn', () => {
                addMonitor( { isMuted: false } );
                startPlaying();
                window.documentPictureInPicture.window = null;
                expect( monitor.isMuted() ).toBe( false );
            } );
        } );

        it( 'should leave a plugin without that check alone', () => {
            const plugin = {};
            document.querySelector( '.video-js' ).player.playbackAudit = () => plugin;
            passTime();
            expect( plugin ).toEqual( {} );
        } );
    } );

    it( 'should carry on when the next lesson uses the same video', async () => {
        await loadPage();
        const video = showLesson();
        await open();
        history.pushState( null, '', '/learning/a-course/next-lesson' );
        video.duration = 90;
        video.dispatchEvent( new Event( 'durationchange' ) );
        changePage();
        expect( inWindow( '.time' ).textContent ).toBe( '0:00 / 1:30' );
        expect( pip.close ).not.toHaveBeenCalled();
    } );

    it( 'should take over the next lesson\u2019s player in the same window', async () => {
        await loadPage();
        const first = showLesson();
        await open();
        const second = showLesson();
        expect( first.paused ).toBe( true );
        expect( pip.document.querySelectorAll( 'video' ) ).toHaveLength( 1 );
        expect( inWindow( 'video' ) ).toBe( second );
        expect( second.play ).toHaveBeenCalled();
        expect( launcher().title ).toBe( 'Focus mini player' );
        inWindow( '[aria-label="Pause"]' ).click();
        expect( second.paused ).toBe( true );
        pip.close();
        expect( document.querySelector( 'video' ) ).toBe( second );
    } );

    it( 'should not replace a pressed icon when the page changes, such as with each caption', async () => {
        await loadPage();
        showLesson();
        await open();
        const pressed = inWindow( '[aria-label="Mute"]' ).firstElementChild;
        changePage();
        expect( inWindow( '[aria-label="Mute"]' ).firstElementChild ).toBe( pressed );
    } );

    it( 'should not start a next lesson that is paused', async () => {
        await loadPage();
        showLesson();
        await open();
        const second = showLesson( { isPlaying: false } );
        expect( second.play ).not.toHaveBeenCalled();
        expect( inWindow( '.play-toggle' ).title ).toBe( 'Play' );
    } );

    it( 'should close when no video follows, such as at a quiz', async () => {
        await loadPage();
        const video = showLesson();
        await open();
        lesson().innerHTML = '<div class="classroom-quiz">Question 1</div>';
        changePage();
        expect( video.paused ).toBe( true );
        expect( inWindow( '.status' ).textContent ).toBe( 'Waiting for the next video\u2026' );
        jest.advanceTimersByTime( 9999 );
        expect( pip.close ).not.toHaveBeenCalled();
        jest.advanceTimersByTime( 1 );
        expect( pip.close ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'should stay open when the next video comes after a short wait', async () => {
        await loadPage();
        showLesson();
        await open();
        lesson().innerHTML = '';
        changePage();
        jest.advanceTimersByTime( 5000 );
        const next = showLesson();
        jest.advanceTimersByTime( 20000 );
        expect( pip.close ).not.toHaveBeenCalled();
        expect( inWindow( 'video' ) ).toBe( next );
        expect( inWindow( '.status' ).textContent ).toBe( '' );
    } );
} );
