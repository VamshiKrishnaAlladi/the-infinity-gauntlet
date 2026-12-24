const CHECK_INTERVAL_MS = 200;

export function formatClock( totalSeconds ) {
    const minutes = Math.floor( totalSeconds / 60 );
    return `${minutes}:${String( totalSeconds % 60 ).padStart( 2, '0' )}`;
}

// Checks more often than once a second, so a delayed timer never skips a number.
export function startCountdown( { expiresAt, signal, onSecond, onEnd } ) {
    let shownSeconds = null;

    function check() {
        const remainingSeconds = Math.max( 0, Math.ceil( ( expiresAt - Date.now() ) / 1000 ) );
        if ( remainingSeconds === 0 ) {
            clearInterval( timer );
            onEnd();
            return;
        }
        if ( remainingSeconds === shownSeconds ) return;
        shownSeconds = remainingSeconds;
        onSecond( remainingSeconds );
    }

    const timer = setInterval( check, CHECK_INTERVAL_MS );
    signal.addEventListener( 'abort', () => clearInterval( timer ), { once: true } );
    check();
}
