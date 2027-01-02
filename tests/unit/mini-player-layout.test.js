const { fitInside, placeMiniPlayer, resetMiniPlayer, handleBoundsChanged } = require( '../../src/mini-player-layout' );

const SCREEN = { left: 0, top: 25, width: 1500, height: 900 };
const DEFAULT_PLACE = { left: 1080, top: 640, width: 400, height: 259 };
const SAVED = { left: 60, top: 90, width: 640, height: 400 };

describe( 'Mini player layout', () => {
    let miniPlayer;
    let local;
    let session;
    let largestWidth;
    let screens;
    const readMainScreen = jest.fn();
    const bounds = () => { const { left, top, width, height } = miniPlayer; return { left, top, width, height }; };
    const drag = changes => {
        Object.assign( miniPlayer, changes );
        return handleBoundsChanged( { ...miniPlayer } );
    };
    const open = ( place = DEFAULT_PLACE, id = miniPlayer.id + 1 ) => {
        miniPlayer = { id, alwaysOnTop: true, ...place };
        return placeMiniPlayer( readMainScreen );
    };

    beforeEach( () => {
        miniPlayer = { id: 1 };
        local = {};
        session = {};
        largestWidth = Infinity;
        screens = [ SCREEN ];
        readMainScreen.mockResolvedValue( SCREEN );
        chrome.storage.local.get.mockImplementation( async () => ( { ...local } ) );
        chrome.storage.local.set.mockImplementation( async changes => { Object.assign( local, changes ); } );
        chrome.storage.session.get.mockImplementation( async () => ( { ...session } ) );
        chrome.storage.session.set.mockImplementation( async changes => { Object.assign( session, changes ); } );
        chrome.windows.getAll.mockImplementation( async () => [ { id: 99, alwaysOnTop: false, ...SCREEN }, { ...miniPlayer } ] );
        chrome.windows.get.mockImplementation( async () => ( { ...miniPlayer } ) );
        // As in Chrome: a place that is mostly off every screen is refused, and a shrunk window lands elsewhere.
        chrome.windows.update.mockImplementation( async ( id, changes ) => {
            const next = { ...bounds(), ...changes };
            const isVisible = screens.some( screen => {
                const width = Math.min( next.left + next.width, screen.left + screen.width ) - Math.max( next.left, screen.left );
                const height = Math.min( next.top + next.height, screen.top + screen.height ) - Math.max( next.top, screen.top );
                return width > 0 && height > 0 && width * height >= next.width * next.height / 2;
            } );
            if ( !isVisible ) throw new Error( 'Invalid value for bounds. Bounds must be at least 50% within visible screen space.' );
            const isShrunk = next.width > largestWidth;
            if ( isShrunk ) Object.assign( next, { left: 300, top: 300, height: Math.round( next.height * largestWidth / next.width ), width: largestWidth } );
            Object.assign( miniPlayer, next );
            await handleBoundsChanged( { ...miniPlayer } );
        } );
    } );

    it( 'should leave the first mini player where the browser put it, and save nothing', async () => {
        await open();
        expect( chrome.windows.update ).not.toHaveBeenCalled();
        expect( local ).toEqual( {} );
    } );

    it( 'should save a move and a resize, and reuse them for the next mini player', async () => {
        await open();
        await drag( { left: 60, top: 90 } );
        await drag( { width: 640, height: 400 } );
        expect( local.miniPlayerLayout ).toEqual( SAVED );
        await open();
        expect( bounds() ).toEqual( SAVED );
        expect( local.miniPlayerLayout ).toEqual( SAVED );
    } );

    it( 'should not move a mini player that already opened in the right place', async () => {
        local.miniPlayerLayout = SAVED;
        await open( SAVED );
        expect( chrome.windows.update ).not.toHaveBeenCalled();
        expect( readMainScreen ).not.toHaveBeenCalled();
    } );

    it( 'should stay fully on a smaller screen without changing what was saved', async () => {
        const saved = { left: 1000, top: 700, width: 640, height: 400 };
        local.miniPlayerLayout = saved;
        const small = { left: 0, top: 25, width: 1200, height: 700 };
        readMainScreen.mockResolvedValue( small );
        screens = [ small ];
        await open();
        expect( bounds() ).toEqual( { left: 560, top: 325, width: 640, height: 400 } );
        expect( local.miniPlayerLayout ).toEqual( saved );
    } );

    it( 'should use another screen while it is there, and the main one when it is gone', async () => {
        const saved = { left: 1700, top: 100, width: 640, height: 400 };
        local.miniPlayerLayout = saved;
        screens = [ SCREEN, { left: 1500, top: 0, width: 1280, height: 800 } ];
        await open();
        expect( bounds() ).toEqual( saved );
        screens = [ SCREEN ];
        await open();
        expect( bounds() ).toEqual( { ...saved, left: 860 } );
        expect( local.miniPlayerLayout ).toEqual( saved );
    } );

    it( 'should keep the saved position and size when the browser shrinks the window', async () => {
        local.miniPlayerLayout = { left: 60, top: 90, width: 1000, height: 600 };
        largestWidth = 800;
        await open();
        expect( bounds() ).toEqual( { left: 60, top: 90, width: 800, height: 480 } );
        await drag( { left: 200 } );
        expect( local.miniPlayerLayout ).toEqual( { left: 200, top: 90, width: 1000, height: 600 } );
        await drag( { width: 500, height: 300 } );
        expect( local.miniPlayerLayout ).toEqual( { left: 200, top: 90, width: 500, height: 300 } );
    } );

    it( 'should ignore other windows, and picture-in-picture windows it did not open', async () => {
        await open();
        await handleBoundsChanged( { id: 99, alwaysOnTop: false, ...SAVED } );
        await handleBoundsChanged( { id: 50, alwaysOnTop: true, ...SAVED } );
        expect( local ).toEqual( {} );
    } );

    it( 'should do nothing when the mini player was closed at once', async () => {
        local.miniPlayerLayout = SAVED;
        chrome.windows.getAll.mockResolvedValue( [ { id: 99, alwaysOnTop: false } ] );
        await placeMiniPlayer( readMainScreen );
        expect( chrome.windows.update ).not.toHaveBeenCalled();
    } );

    describe( 'reset', () => {
        const FRAME = { width: 0, height: 34 };
        // Chrome's own first place: the room left around the window, less 2% of it as a gap.
        const CHROME_DEFAULT = { left: 1083, top: 649, width: 400, height: 259 };

        beforeEach( async () => {
            chrome.storage.local.remove.mockImplementation( async key => { delete local[ key ]; } );
            await open( SAVED );
            await drag( { left: 200 } );
        } );

        it( 'should forget the saved layout and put the open window where Chrome first puts one, without saving that', async () => {
            await resetMiniPlayer( FRAME, readMainScreen );
            expect( bounds() ).toEqual( CHROME_DEFAULT );
            expect( local.miniPlayerLayout ).toBeUndefined();
            await drag( {} );
            expect( local.miniPlayerLayout ).toBeUndefined();
        } );

        it( 'should save the next move from the new place', async () => {
            await resetMiniPlayer( FRAME, readMainScreen );
            await drag( { left: 700 } );
            expect( local.miniPlayerLayout ).toEqual( { ...CHROME_DEFAULT, left: 700 } );
        } );

        it.each( [ undefined, { width: -5, height: 'x' }, { width: 1.5, height: 900 } ] )( 'should not believe a frame of %j', async frame => {
            await resetMiniPlayer( frame, readMainScreen );
            expect( bounds() ).toEqual( { left: 1082, top: 682, width: 400, height: 225 } );
        } );

        it( 'should only forget the layout when the window is already gone', async () => {
            chrome.windows.getAll.mockResolvedValue( [ { id: 99, alwaysOnTop: false } ] );
            chrome.windows.update.mockClear();
            await resetMiniPlayer( FRAME, readMainScreen );
            expect( local.miniPlayerLayout ).toBeUndefined();
            expect( chrome.windows.update ).not.toHaveBeenCalled();
        } );
    } );

    it( 'should shrink a layout that is larger than the screen', () => {
        expect( fitInside( { left: -50, top: 0, width: 2000, height: 1000 }, SCREEN ) ).toEqual( SCREEN );
    } );
} );
