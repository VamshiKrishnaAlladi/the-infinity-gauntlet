const {
    padDatePart,
    getLocalTimestampPrefix,
    sanitizeFilenamePart,
    getScreenshotFilename,
    formatClockTime,
    formatCaptureDate
} = require( '../../src/utils/time-format' );

describe( 'Time Format Utilities', () => {
    describe( 'padDatePart', () => {
        it( 'should left-pad single digits to two characters', () => {
            expect( padDatePart( 5 ) ).toBe( '05' );
            expect( padDatePart( 12 ) ).toBe( '12' );
        } );
    } );

    describe( 'getLocalTimestampPrefix', () => {
        it( 'should format morning times with AM and 12-hour clock', () => {
            expect( getLocalTimestampPrefix( new Date( 2026, 4, 25, 9, 5, 3 ) ) )
                .toBe( '2026-05-25 09.05.03 AM' );
        } );

        it( 'should format noon as 12 PM', () => {
            expect( getLocalTimestampPrefix( new Date( 2026, 4, 25, 12, 15, 9 ) ) )
                .toBe( '2026-05-25 12.15.09 PM' );
        } );

        it( 'should format midnight as 12 AM', () => {
            expect( getLocalTimestampPrefix( new Date( 2026, 4, 25, 0, 0, 0 ) ) )
                .toBe( '2026-05-25 12.00.00 AM' );
        } );

        it( 'should format afternoon times with PM and 12-hour clock', () => {
            expect( getLocalTimestampPrefix( new Date( 2026, 4, 25, 23, 26, 7 ) ) )
                .toBe( '2026-05-25 11.26.07 PM' );
        } );
    } );

    describe( 'formatClockTime', () => {
        it.each( [
            [ '19:00', '7 PM' ],
            [ '07:30', '7:30 AM' ],
            [ '00:00', '12 AM' ],
            [ '12:05', '12:05 PM' ]
        ] )( 'should show %s as %s', ( time, label ) => {
            expect( formatClockTime( time ) ).toBe( label );
        } );
    } );

    describe( 'sanitizeFilenamePart', () => {
        it( 'should replace illegal filename characters and collapse whitespace', () => {
            expect( sanitizeFilenamePart( 'Backup: Cluster/Prod?*' ) ).toBe( 'Backup Cluster Prod' );
        } );

        it( 'should fall back to a default for empty input', () => {
            expect( sanitizeFilenamePart( '' ) ).toBe( 'Untitled Page' );
            expect( sanitizeFilenamePart( '   ' ) ).toBe( 'Untitled Page' );
        } );
    } );

    describe( 'getScreenshotFilename', () => {
        const date = new Date( 2026, 4, 25, 11, 26, 7 );

        it( 'should include the timestamp prefix by default', () => {
            expect( getScreenshotFilename( 'Backup: Cluster/Prod?*', { date } ) )
                .toBe( '[2026-05-25 11.26.07 AM] Backup Cluster Prod.png' );
        } );

        it.each( [ [ true, 'Plans', '[TIME] Plans.png' ], [ false, 'Plans', 'Plans.png' ], [ true, '', '[TIME] Untitled Page.png' ] ] )(
            'should not repeat a time the title already starts with (%s, "%s")', ( includeTimestamp, rest, expected ) => {
                const time = getLocalTimestampPrefix( date );
                expect( getScreenshotFilename( `[${time}] ${rest}`, { date, includeTimestamp } ) ).toBe( expected.replace( 'TIME', time ) );
            }
        );

        it( 'should keep a different time that is part of the title', () => {
            expect( getScreenshotFilename( '[2020-01-01 01.00.00 AM] Plans', { date, includeTimestamp: false } ) )
                .toBe( '[2020-01-01 01.00.00 AM] Plans.png' );
        } );

        it( 'should omit the timestamp when includeTimestamp is false', () => {
            expect( getScreenshotFilename( 'Backup: Cluster/Prod?*', { date, includeTimestamp: false } ) )
                .toBe( 'Backup Cluster Prod.png' );
        } );

        it( 'should append a suffix when provided', () => {
            expect( getScreenshotFilename( 'Library Capture', { date, suffix: 'original' } ) )
                .toBe( '[2026-05-25 11.26.07 AM] Library Capture - original.png' );
        } );
    } );

    it.each( [
        [ new Date( 2026, 11, 25, 18, 42 ), 'Today, 6:42 PM' ],
        [ new Date( 2026, 11, 25, 0, 5 ), 'Today, 12:05 AM' ],
        [ new Date( 2026, 11, 24, 23, 59 ), 'Yesterday' ],
        [ new Date( 2026, 11, 21, 9, 0 ), '21 Dec' ],
        [ new Date( 2025, 11, 25, 9, 0 ), '25 Dec 2025' ],
        [ undefined, 'Unknown date' ]
    ] )( 'should show a capture from %s as "%s"', ( date, text ) => {
        expect( formatCaptureDate( date, new Date( 2026, 11, 25, 20, 0 ) ) ).toBe( text );
    } );
} );
