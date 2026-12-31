const captureFrames = require( '../../src/capture-frames' );

const makeBox = ( left, top, width, height ) => ( { left, top, right: left + width, bottom: top + height } );
const makeArea = ( box, viewport, others ) => ( {
    box, viewport, contentTop: box.top, contentBottom: box.bottom, isWindow: false, isUsable: true, y: 0, isAtEnd: false, scrollHeight: 5000, ...others
} );
const makeHolder = ( box, viewport, visibleBox = box ) => ( { isFound: true, box, visibleBox, viewport } );
const WINDOW = { width: 1000, height: 800 };

describe( 'Frames of a captured page', () => {
    beforeEach( () => {
        jest.spyOn( console, 'debug' ).mockImplementation( () => { } );
        jest.spyOn( console, 'warn' ).mockImplementation( () => { } );
    } );

    afterEach( () => {
        jest.restoreAllMocks();
        chrome.scripting.executeScript.mockReset();
        chrome.webNavigation.getAllFrames.mockReset();
    } );

    describe( 'where an area is on screen', () => {
        it( 'should add up the places of nested frames', () => {
            const area = makeArea( makeBox( 10, 20, 500, 300 ), { width: 520, height: 330 } );
            const placed = captureFrames.placeOnScreen( area, [
                makeHolder( makeBox( 30, 50, 520, 330 ), { width: 600, height: 400 } ),
                makeHolder( makeBox( 200, 100, 600, 400 ), WINDOW )
            ] );
            expect( placed ).toEqual( expect.objectContaining( { box: makeBox( 240, 170, 500, 300 ), viewport: WINDOW, hiddenTop: 0, hiddenBottom: 0 } ) );
        } );

        it( 'should leave out what a frame around it cuts off, and tell how much', () => {
            const frame = makeBox( 0, -40, 1000, 900 );
            const area = makeArea( makeBox( 0, 0, 1000, 900 ), { width: 1000, height: 900 }, { isWindow: true } );
            const placed = captureFrames.placeOnScreen( area, [ makeHolder( frame, WINDOW, makeBox( 0, 0, 1000, 800 ) ) ] );
            expect( placed ).toEqual( expect.objectContaining( { box: makeBox( 0, 0, 1000, 800 ), hiddenTop: 40, hiddenBottom: 60, isWindow: false } ) );
        } );

        it.each( [
            [ 'a scaled area', { isUsable: false }, makeHolder( makeBox( 0, 0, 500, 300 ), WINDOW ) ],
            [ 'a frame that was not found', {}, { isFound: false } ],
            [ 'a frame of another size than its page', {}, makeHolder( makeBox( 0, 0, 400, 240 ), WINDOW ) ]
        ] )( 'should not guess with %s', ( _name, others, holder ) => {
            const area = makeArea( makeBox( 0, 0, 500, 300 ), { width: 500, height: 300 }, others );
            expect( captureFrames.placeOnScreen( area, [ holder ] ) ).toBeNull();
        } );
    } );

    describe( 'what to capture', () => {
        const TOKEN = /^[0-9a-f-]{36}$/;

        // Frame ids to their parent, what they answer to readArea, and where their parent says they are.
        function openPage( frames ) {
            chrome.webNavigation.getAllFrames.mockResolvedValue( Object.entries( frames ).map( ( [ id, { parentFrameId = -1 } ] ) => ( { frameId: Number( id ), parentFrameId } ) ) );
            const tokens = new Map();
            chrome.scripting.executeScript.mockImplementation( async ( { target, args } ) => {
                const id = target.frameIds[ 0 ];
                const { area, isBroken } = frames[ id ];
                if ( isBroken ) throw new Error( 'Cannot access frame' );
                const [ name, [ token ] = [] ] = args || [];
                if ( name === 'announceFrame' ) tokens.set( token, id );
                const answers = {
                    find: { hasScroller: Boolean( area ), title: `Frame ${id}`, backgroundColor: '#fff', devicePixelRatio: 1 },
                    readArea: area || makeArea( makeBox( 0, 0, 1000, 800 ), WINDOW, { isWindow: true, isAtEnd: true, scrollHeight: 800 } ),
                    readFrame: frames[ tokens.get( token ) ]?.holder || { isFound: false }
                };
                return [ { result: answers[ name ] || {} } ];
            } );
            return captureFrames.open( 1 );
        }

        const inFrame = ( width, height, others ) => ( {
            parentFrameId: 0,
            area: makeArea( makeBox( 0, 0, width, height ), { width, height } ),
            holder: makeHolder( makeBox( 100, 50, width, height ), WINDOW ),
            ...others
        } );

        it( 'should choose the largest amount of hidden content, and give each frame its own token', async () => {
            const view = await openPage( { 0: {}, 4: inFrame( 800, 700 ), 6: inFrame( 500, 400 ) } );
            expect( view ).toEqual( expect.objectContaining( { frameId: 4, title: 'Frame 4', isPlaceUnknown: false, frameIds: [ 0, 4, 6 ] } ) );
            expect( view.area.box ).toEqual( makeBox( 100, 50, 800, 700 ) );
            const tokens = chrome.scripting.executeScript.mock.calls.filter( ( [ { args } ] ) => args?.[ 0 ] === 'expectFrame' ).map( ( [ { args } ] ) => args[ 1 ][ 0 ] );
            expect( tokens ).toEqual( [ expect.stringMatching( TOKEN ), expect.stringMatching( TOKEN ) ] );
            expect( new Set( tokens ).size ).toBe( 2 );
        } );

        it( 'should skip small frames and frames it cannot reach', async () => {
            const view = await openPage( { 0: {}, 4: inFrame( 300, 250 ), 6: { ...inFrame( 800, 700 ), isBroken: true } } );
            expect( view ).toEqual( expect.objectContaining( { frameId: 0, hasScroller: false, isPlaceUnknown: false, frameIds: [ 0, 4 ] } ) );
            expect( view.area.isAtEnd ).toBe( true );
        } );

        it( 'should have nothing to capture when the only place is unknown', async () => {
            const view = await openPage( { 0: {}, 4: inFrame( 800, 700, { holder: { isFound: false } } ) } );
            expect( view ).toEqual( expect.objectContaining( { area: null, isPlaceUnknown: true } ) );
        } );

        it( 'should fall back to the next best place, and say so', async () => {
            const view = await openPage( { 0: {}, 4: inFrame( 800, 700, { holder: { isFound: false } } ), 6: inFrame( 500, 400 ) } );
            expect( view ).toEqual( expect.objectContaining( { frameId: 6, isPlaceUnknown: true } ) );
        } );

        it( 'should not lose a frame whose parent cannot be reached without saying so', async () => {
            const view = await openPage( { 0: {}, 4: { parentFrameId: 0, isBroken: true }, 6: inFrame( 800, 700, { parentFrameId: 4 } ) } );
            expect( view ).toEqual( expect.objectContaining( { area: null, isPlaceUnknown: true } ) );
        } );

        it( 'should fail when the page itself cannot be reached', async () => {
            await expect( openPage( { 0: { isBroken: true } } ) ).rejects.toThrow( 'Cannot access frame' );
        } );
    } );

    describe( 'working on the frames', () => {
        const view = { tabId: 1, frameId: 6, holders: [ { frameId: 4, childId: 6, token: 'inner' }, { frameId: 0, childId: 4, token: 'outer' } ] };
        const getCalls = () => chrome.scripting.executeScript.mock.calls.map( ( [ { target, args } ] ) => [ target.frameIds[ 0 ], ...args ] );

        beforeEach( () => chrome.scripting.executeScript.mockResolvedValue( [ { result: { height: 0, isFound: true } } ] ) );

        it( 'should bring frames into view from the outside in', async () => {
            await captureFrames.reveal( view );
            expect( getCalls() ).toEqual( [ [ 0, 'reveal', [ { token: 'outer' } ] ], [ 4, 'reveal', [ { token: 'inner' } ] ], [ 6, 'reveal', [ {} ] ] ] );
        } );

        it( 'should scroll one frame, and hide what covers it in every frame', async () => {
            await captureFrames.showPart( view, { y: 300, isFirst: false } );
            expect( getCalls() ).toEqual( [
                [ 6, 'showPart', [ { y: 300, isFirst: false } ] ],
                [ 6, 'hideCovering', [ { isFirst: false } ] ],
                [ 4, 'hideCovering', [ { token: 'inner', isFirst: false } ] ],
                [ 0, 'hideCovering', [ { token: 'outer', isFirst: false } ] ]
            ] );
        } );

        it( 'should tell the height of the tallest bar at the end, and whether one runs below', async () => {
            chrome.scripting.executeScript.mockResolvedValueOnce( [ { result: { height: 40 } } ] ).mockResolvedValueOnce( [ { result: { height: 90 } } ] );
            await expect( captureFrames.showEnd( view ) ).resolves.toBe( 90 );
            await expect( captureFrames.hasBarBelow( view, makeBox( 0, 0, 1, 1 ) ) ).resolves.toBe( true );
        } );

        it( 'should treat an empty answer as a failure', async () => {
            chrome.scripting.executeScript.mockResolvedValue( [ { result: null } ] );
            await expect( captureFrames.readPlace( view ) ).rejects.toThrow( 'could not be prepared' );
        } );

        it( 'should put every frame back, even when one is gone or does not answer', async () => {
            jest.useFakeTimers();
            const answers = { 0: () => Promise.reject( new Error( 'Frame is gone' ) ), 4: () => new Promise( () => { } ), 6: async () => [ {} ] };
            chrome.scripting.executeScript.mockImplementation( ( { target } ) => answers[ target.frameIds[ 0 ] ]() );
            const restored = captureFrames.restore( 1, [ 0, 4, 6 ] );
            await jest.advanceTimersByTimeAsync( 1000 );
            await restored;
            expect( chrome.scripting.executeScript ).toHaveBeenCalledTimes( 3 );
            expect( console.warn ).toHaveBeenCalledTimes( 1 );
            jest.useRealTimers();
        } );
    } );
} );
