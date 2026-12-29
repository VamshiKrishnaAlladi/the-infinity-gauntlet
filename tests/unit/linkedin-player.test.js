const fs = require( 'fs' );
const path = require( 'path' );
require( '../../src/youtube-settings' );
const source = [ 'mini-player.js', 'linkedin-player.js' ]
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
        [ 'the YouTube tool', { 'toolEnabled:youtube': { newValue: false } } ]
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

    it( 'should move captions on with the time of a video that was moved, also once it is back', async () => {
        window.eval( fs.readFileSync( path.join( __dirname, '../../src/linkedin-captions.js' ), 'utf8' ) );
        await loadPage();
        const video = showLesson();
        const createTrack = mode => ( { mode, stopTracking: jest.fn(), timeupdateHandler: jest.fn() } );
        const [ shown, off ] = [ createTrack( 'showing' ), createTrack( 'disabled' ) ];
        document.querySelector( '.video-js' ).player = { textTracks: () => ( { 0: shown, 1: off, 2: { mode: 'showing' }, length: 3 } ) };
        const passTime = () => video.dispatchEvent( new Event( 'timeupdate' ) );
        passTime();
        expect( shown.timeupdateHandler ).not.toHaveBeenCalled();
        await open();
        passTime();
        expect( shown.timeupdateHandler ).toHaveBeenCalledTimes( 1 );
        pip.close();
        passTime();
        expect( shown.timeupdateHandler ).toHaveBeenCalledTimes( 2 );
        expect( shown.stopTracking ).toHaveBeenCalledTimes( 2 );
        expect( off.timeupdateHandler ).not.toHaveBeenCalled();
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
