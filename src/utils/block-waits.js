( function( root ) {
    const WAIT_LENGTH_KEY = 'blockWaitLength';
    const DEFAULT_WAIT_LENGTH = 'standard';
    const ACCESS_MINUTES = [ 5, 15, 60 ];

    // Seconds to wait for each number of minutes of access, from the shortest waits to the longest.
    const WAITS = {
        short: { 5: 5, 15: 10, 60: 30 },
        standard: { 5: 10, 15: 20, 60: 60 },
        long: { 5: 30, 15: 60, 60: 120 }
    };

    function getWaitLength( settings ) {
        const saved = settings?.[ WAIT_LENGTH_KEY ];
        return Object.hasOwn( WAITS, saved ) ? saved : DEFAULT_WAIT_LENGTH;
    }

    function getWaitSeconds( length, minutes ) {
        return WAITS[ length ][ minutes ];
    }

    function isShorterWait( length, otherLength ) {
        const lengths = Object.keys( WAITS );
        return lengths.indexOf( length ) < lengths.indexOf( otherLength );
    }

    const api = { WAIT_LENGTH_KEY, ACCESS_MINUTES, getWaitLength, getWaitSeconds, isShorterWait };

    root.InfinityGauntletBlockWaits = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
