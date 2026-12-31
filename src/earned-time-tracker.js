// Measures the time this page is really in use and reports it to the service worker, which adds it to
// or takes it from its group's balance. Runs in every page, but only counts on Earn and Spend sites.
( function() {
    const earnedTime = globalThis.InfinityGauntletEarnedTime;
    const toolState = globalThis.InfinityGauntletToolState;
    const TOOL_ID = 'blocking';
    const CHECK_INTERVAL_MS = 1000;
    // Limiting each step keeps out the time the computer was asleep or the page was frozen.
    const LONGEST_STEP_MS = 2000;
    const REPORT_INTERVAL_MS = 5000;
    const LAST_SECONDS_MS = 10000;
    // Reading or thinking without touching anything still counts for this long.
    const IDLE_AFTER_MS = 2 * 60 * 1000;
    const WARNING_SHOWN_MS = 10000;
    const INPUT_EVENTS = [ 'pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart' ];
    const NOTICE_ID = 'infinity-gauntlet-earned-time-notice';

    function isPlaying( video ) {
        return Boolean( video ) && !video.paused && !video.ended && video.readyState > 2;
    }

    function isPlayingIn( doc ) {
        return [ ...doc.querySelectorAll( 'video' ) ].some( isPlaying );
    }

    // The extension's mini player, or the browser's own, keeps playing while another tab is in front.
    function isPlayingInMiniPlayer( win ) {
        const popout = win.documentPictureInPicture?.window;
        return ( Boolean( popout ) && !popout.closed && isPlayingIn( popout.document ) ) ||
            isPlaying( win.document.pictureInPictureElement );
    }

    function isAudible( media ) {
        return isPlaying( media ) && !media.muted && media.volume > 0;
    }

    // Sound that the page plays through Web Audio, or from an element outside the page, isn't seen.
    function isPlayingSound( doc ) {
        return [ ...doc.querySelectorAll( 'video, audio' ) ].some( isAudible );
    }

    function isInFront( doc ) {
        return doc.visibilityState === 'visible' && doc.hasFocus();
    }

    // A Spend site that plays sound uses time from any tab. An Earn site earns only while it is really in use.
    function isActive( { win, now, lastInputAt, role } ) {
        if ( isPlayingInMiniPlayer( win ) ) return true;
        if ( role === 'spend' && isPlayingSound( win.document ) ) return true;
        if ( !isInFront( win.document ) ) return false;
        return now - lastInputAt < IDLE_AFTER_MS || isPlayingIn( win.document );
    }

    function describeWarning( remainingMs, groups ) {
        const total = `${earnedTime.formatBalance( remainingMs )} of ${earnedTime.LABELS.earnedTime} left on this site.`;
        const shares = ( groups || [] ).filter( group => group.balanceMs > 0 );
        if ( ( groups || [] ).length < 2 || shares.length === 0 ) return total;
        return `${total} ${shares.map( group => `${group.name} ${earnedTime.formatBalance( group.balanceMs )}` ).join( ', ' )}.`;
    }

    function showWarning( doc, text ) {
        doc.getElementById( NOTICE_ID )?.remove();
        const host = doc.createElement( 'div' );
        host.id = NOTICE_ID;
        const shadow = host.attachShadow( { mode: 'closed' } );
        const style = doc.createElement( 'style' );
        style.textContent = `
            p { position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; max-width: 320px; margin: 0;
                padding: 12px 16px; border: 1px solid #323743; border-radius: 10px; background: #1c1f26; color: #eceef2;
                font: 14px/20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / .5); }
            b { color: #f0c768; font-weight: 600; }`;
        const notice = doc.createElement( 'p' );
        notice.setAttribute( 'role', 'status' );
        const strong = doc.createElement( 'b' );
        strong.textContent = 'About a minute left. ';
        notice.append( strong, text );
        shadow.append( style, notice );
        ( doc.body || doc.documentElement ).append( host );
        setTimeout( () => host.remove(), WARNING_SHOWN_MS );
    }

    function createTracker( { win = window, clock = () => performance.now(), send = message => chrome.runtime.sendMessage( message ) } = {} ) {
        let groups = [];
        let blockedUrls = [];
        let isOn = true;
        let lastInputAt = clock();
        let checkedAt = clock();
        let reportedAt = clock();
        let activeMs = 0;
        let remainingMs = null;
        let hasWarned = false;
        let timer = null;

        const noteInput = () => { lastInputAt = clock(); };

        function getRole() {
            return isOn ? earnedTime.findSiteGroups( win.location.href, groups, blockedUrls )?.role || null : null;
        }

        function stop() {
            clearInterval( timer );
            timer = null;
            for ( const type of INPUT_EVENTS ) win.removeEventListener( type, noteInput, true );
        }

        function followWarning( remaining, shares ) {
            if ( remaining === null || remaining > earnedTime.WARNING_MS * 1.5 ) hasWarned = false;
            if ( remaining === null || hasWarned || remaining <= 0 || remaining > earnedTime.WARNING_MS ) return;
            hasWarned = true;
            showWarning( win.document, describeWarning( remaining, shares ) );
        }

        async function report() {
            const ms = Math.round( activeMs );
            activeMs = 0;
            reportedAt = clock();
            try {
                const answer = await send( { type: 'recordActivity', url: win.location.href, activeMs: ms } );
                remainingMs = answer?.success ? answer.remainingMs : null;
                followWarning( remainingMs, answer?.groups );
            } catch ( error ) {
                // Reloading or removing the extension cuts this page off for good.
                if ( !chrome.runtime?.id ) stop();
                else console.error( 'Infinity Gauntlet: Could not report earned time:', error );
            }
        }

        function getReportInterval() {
            return remainingMs !== null && remainingMs <= LAST_SECONDS_MS ? CHECK_INTERVAL_MS : REPORT_INTERVAL_MS;
        }

        function check() {
            const now = clock();
            const step = Math.min( now - checkedAt, LONGEST_STEP_MS );
            checkedAt = now;
            const role = getRole();
            if ( !role ) {
                activeMs = 0;
                remainingMs = null;
                return null;
            }
            if ( isActive( { win, now, lastInputAt, role } ) ) activeMs += step;
            if ( activeMs > 0 && now - reportedAt >= getReportInterval() ) return report();
            return null;
        }

        // Without any groups nothing runs, so pages pay nothing for a feature that isn't used.
        function follow( settings ) {
            groups = earnedTime.readGroups( settings );
            blockedUrls = settings?.[ earnedTime.BLOCK_LIST_KEY ] || [];
            isOn = toolState.isToolEnabled( settings, TOOL_ID );
            if ( groups.length === 0 || !isOn ) {
                stop();
                return;
            }
            if ( timer ) return;
            checkedAt = clock();
            for ( const type of INPUT_EVENTS ) win.addEventListener( type, noteInput, { capture: true, passive: true } );
            timer = setInterval( check, CHECK_INTERVAL_MS );
        }

        const keys = [ earnedTime.GROUPS_KEY, earnedTime.BLOCK_LIST_KEY, toolState.getToolKey( TOOL_ID ) ];

        async function load() {
            follow( await chrome.storage.sync.get( keys ) );
        }

        function handleChange( changes, areaName ) {
            if ( areaName !== 'sync' || !keys.some( key => key in changes ) ) return null;
            return load().catch( error => console.error( 'Infinity Gauntlet: Could not read earned time groups:', error ) );
        }

        return { load, handleChange, check, stop, follow };
    }

    if ( typeof module === 'undefined' ) {
        const tracker = createTracker();
        tracker.load().catch( error => console.error( 'Infinity Gauntlet: Could not read earned time groups:', error ) );
        chrome.storage.onChanged.addListener( tracker.handleChange );
    }

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = { createTracker, isActive, describeWarning, IDLE_AFTER_MS };
    }
} )();
