( function( root ) {
    const MONTH_NAMES = [ 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ];

    function padDatePart( value ) {
        return value.toString().padStart( 2, '0' );
    }

    // Turns a saved "19:30" into "7:30 PM", and "19:00" into "7 PM".
    function formatClockTime( time ) {
        const [ hours, minutes ] = time.split( ':' ).map( Number );
        const minutesPart = minutes === 0 ? '' : `:${padDatePart( minutes )}`;
        return `${( hours % 12 ) || 12}${minutesPart} ${hours < 12 ? 'AM' : 'PM'}`;
    }

    function formatCaptureDate( timestamp, now = new Date() ) {
        const date = new Date( timestamp );
        if ( Number.isNaN( date.getTime() ) ) return 'Unknown date';

        const yesterday = new Date( now );
        yesterday.setDate( now.getDate() - 1 );
        if ( date.toDateString() === now.toDateString() ) {
            return `Today, ${formatClockTime( `${date.getHours()}:${date.getMinutes()}` )}`;
        }
        if ( date.toDateString() === yesterday.toDateString() ) return 'Yesterday';

        const day = `${date.getDate()} ${MONTH_NAMES[ date.getMonth() ]}`;
        return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
    }

    function getLocalTimestampPrefix( date = new Date() ) {
        const period = date.getHours() < 12 ? 'AM' : 'PM';
        const hours = padDatePart( ( date.getHours() % 12 ) || 12 );
        const year = date.getFullYear();
        const month = padDatePart( date.getMonth() + 1 );
        const day = padDatePart( date.getDate() );
        const minutes = padDatePart( date.getMinutes() );
        const seconds = padDatePart( date.getSeconds() );

        return `${year}-${month}-${day} ${hours}.${minutes}.${seconds} ${period}`;
    }

    function sanitizeFilenamePart( value ) {
        return ( value || 'Untitled Page' )
            .replace( /[<>:"/\\|?*\u0000-\u001F]/g, ' ' )
            .replace( /\s+/g, ' ' )
            .trim()
            .slice( 0, 120 ) || 'Untitled Page';
    }

    function getScreenshotFilename( title, { date = new Date(), includeTimestamp = true, suffix = '' } = {} ) {
        const timestamp = `[${getLocalTimestampPrefix( date )}]`;
        const cleanTitle = sanitizeFilenamePart( title );
        // A file name pasted in as the title already starts with the time.
        const name = cleanTitle.startsWith( timestamp ) ? sanitizeFilenamePart( cleanTitle.slice( timestamp.length ) ) : cleanTitle;
        const suffixPart = suffix ? ` - ${suffix}` : '';
        return `${includeTimestamp ? `${timestamp} ` : ''}${name}${suffixPart}.png`;
    }

    const api = {
        padDatePart,
        formatClockTime,
        formatCaptureDate,
        getLocalTimestampPrefix,
        sanitizeFilenamePart,
        getScreenshotFilename
    };

    root.InfinityGauntletTimeFormat = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
