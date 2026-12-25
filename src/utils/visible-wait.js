const CHECK_INTERVAL_MS = 200;
const LONGEST_STEP_MS = 1000;

// Counts only while this page is in view. Limiting each step keeps out the time the computer was asleep,
// and performance.now ignores changes to the computer's clock.
export function startVisibleWait( { seconds, signal, onSecond, onEnd } ) {
    let waitedMs = 0;
    let checkedAt = performance.now();
    let shownSeconds = null;

    function check() {
        const now = performance.now();
        if ( document.visibilityState === 'visible' ) waitedMs += Math.min( now - checkedAt, LONGEST_STEP_MS );
        checkedAt = now;

        const remaining = Math.max( 0, Math.ceil( seconds - waitedMs / 1000 ) );
        if ( remaining === 0 ) {
            clearInterval( timer );
            onEnd();
        } else if ( remaining !== shownSeconds ) {
            shownSeconds = remaining;
            onSecond( remaining );
        }
    }

    const timer = setInterval( check, CHECK_INTERVAL_MS );
    signal.addEventListener( 'abort', () => clearInterval( timer ), { once: true } );
    check();
}
