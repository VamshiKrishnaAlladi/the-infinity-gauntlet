const { ACCESS_MINUTES, getWaitLength, getWaitSeconds, isShorterWait } = require( '../../src/utils/block-waits' );

describe( 'Waits before a blocked page opens', () => {
    it.each( [
        [ 'short', [ 5, 10, 30 ] ], [ 'standard', [ 10, 20, 60 ] ], [ 'long', [ 30, 60, 120 ] ]
    ] )( 'should have a %s set for 5, 15 and 60 minutes', ( length, seconds ) => {
        expect( ACCESS_MINUTES.map( minutes => getWaitSeconds( length, minutes ) ) ).toEqual( seconds );
    } );

    it.each( [ [ undefined ], [ {} ], [ { blockWaitLength: 'constructor' } ], [ { blockWaitLength: 5 } ] ] )(
        'should use the standard waits for %j', settings => {
            expect( getWaitLength( settings ) ).toBe( 'standard' );
        }
    );

    it( 'should know which of two is shorter', () => {
        expect( isShorterWait( 'short', 'standard' ) ).toBe( true );
        expect( isShorterWait( 'long', 'standard' ) ).toBe( false );
        expect( isShorterWait( 'long', 'long' ) ).toBe( false );
    } );
} );
