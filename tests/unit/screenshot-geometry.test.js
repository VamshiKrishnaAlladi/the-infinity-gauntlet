const fc = require( 'fast-check' );
const { getHandleAt, getRectBetween, getResizeHandles, moveRect, resizeRect } = require( '../../src/editor/geometry' );

const BOUNDS = { width: 200, height: 100 };
const RECT = { x: 20, y: 20, width: 100, height: 40 };

describe( 'Editor geometry', () => {
    it( 'should make the same box whichever way it is dragged', () => {
        const box = { x: 10, y: 5, width: 20, height: 35 };
        expect( getRectBetween( { x: 30, y: 40 }, { x: 10, y: 5 } ) ).toEqual( box );
        expect( getRectBetween( { x: 10, y: 5 }, { x: 30, y: 40 } ) ).toEqual( box );
    } );

    it( 'should never make a box smaller or push it outside by moving it', () => {
        const coordinate = fc.integer( { min: -500, max: 500 } );
        fc.assert( fc.property( coordinate, coordinate, ( x, y ) => {
            const moved = moveRect( RECT, { x: 0, y: 0 }, { x, y }, BOUNDS );
            expect( [ moved.width, moved.height ] ).toEqual( [ 100, 40 ] );
            expect( moved.x >= 0 && moved.x <= 100 && moved.y >= 0 && moved.y <= 60 ).toBe( true );
        } ) );
    } );

    it.each( [
        [ 'se', { x: 10, y: 5 }, { x: 20, y: 20, width: 110, height: 45 } ],
        [ 'nw', { x: 10, y: 5 }, { x: 30, y: 25, width: 90, height: 35 } ],
        [ 'e', { x: 10, y: 5 }, { x: 20, y: 20, width: 110, height: 40 } ],
        [ 'n', { x: 10, y: -500 }, { x: 20, y: 0, width: 100, height: 60 } ],
        [ 'w', { x: 130, y: 0 }, { x: 120, y: 20, width: 30, height: 40 } ]
    ] )( 'should resize from %s, stop at the edge and allow turning over', ( handle, by, expected ) => {
        expect( resizeRect( RECT, { x: 0, y: 0 }, by, handle, BOUNDS ) ).toEqual( expected );
    } );

    it( 'should offer only corners on short sides', () => {
        const names = rect => getResizeHandles( rect, 40 ).map( handle => handle.name );
        expect( names( RECT ) ).toEqual( [ 'nw', 'ne', 'se', 'sw', 'n', 's', 'e', 'w' ] );
        expect( names( { ...RECT, height: 20 } ) ).toEqual( [ 'nw', 'ne', 'se', 'sw', 'n', 's' ] );
        expect( names( { ...RECT, width: 20, height: 20 } ) ).toEqual( [ 'nw', 'ne', 'se', 'sw' ] );
    } );

    it( 'should find the handle under the pointer', () => {
        expect( getHandleAt( { x: 123, y: 57 }, RECT, { tolerance: 5 } ) ).toBe( 'se' );
        expect( getHandleAt( { x: 70, y: 40 }, RECT, { tolerance: 5 } ) ).toBeNull();
    } );
} );
