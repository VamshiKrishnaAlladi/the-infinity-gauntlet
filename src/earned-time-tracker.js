// Measures the time this page is really in use and reports it to the service worker, which adds it to
// or takes it from its group's balance, and shows the balance in a corner of the page. Runs in every page,
// but only counts on Earn and Spend sites.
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
    const IDLE_AFTER_MS = 60 * 1000;
    const INPUT_EVENTS = [ 'pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart' ];
    const INDICATOR_ID = 'infinity-gauntlet-earned-time';
    const COLLAPSED_KEY = 'earnedTimeIndicatorCollapsed';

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

    function isInFront( doc ) {
        return doc.visibilityState === 'visible' && doc.hasFocus();
    }

    // 'mini' counts from any tab. 'front' counts only while the page is in front and in use, and the
    // service worker checks with the browser that its tab really is in front of the focused window.
    function getActivity( { win, now, lastInputAt } ) {
        if ( isPlayingInMiniPlayer( win ) ) return 'mini';
        if ( !isInFront( win.document ) ) return null;
        return now - lastInputAt < IDLE_AFTER_MS || isPlayingIn( win.document ) ? 'front' : null;
    }

    function describeShares( groups ) {
        return groups.map( group => `${group.name} ${earnedTime.formatBalance( group.balanceMs )}` ).join( ', ' );
    }

    function describeWarning( remainingMs, groups ) {
        const total = `${earnedTime.formatBalance( remainingMs )} of ${earnedTime.LABELS.earnedTime} left on this site.`;
        const shares = ( groups || [] ).filter( group => group.balanceMs > 0 );
        if ( ( groups || [] ).length < 2 || shares.length === 0 ) return total;
        return `${total} ${describeShares( shares )}.`;
    }

    // `balanceMs` is what the page shows now: the group's balance on an Earn site, the time left on a Spend site.
    function describeIndicator( { role, balanceMs, groups, isCounting, isWarning } ) {
        const time = earnedTime.formatBalance( balanceMs );
        if ( role === 'earn' ) {
            return { state: isCounting ? 'earning' : 'paused', time, label: `${isCounting ? 'Earning' : 'Paused'} \u00b7 ${groups[ 0 ].name}` };
        }
        const where = groups.length > 1 ? describeShares( groups ) : groups[ 0 ].name;
        const state = isWarning ? 'warning' : isCounting ? 'spending' : 'paused';
        return { state, time, label: `${isWarning ? 'About a minute left' : 'left'} \u00b7 ${where}` };
    }

    const INDICATOR_STYLE = `
        :host { all: initial; }
        button { position: fixed; z-index: 2147483647; left: 12px; bottom: 12px; display: flex; align-items: center; gap: 8px;
            max-width: min(360px, calc(100vw - 24px)); margin: 0; padding: 5px 12px 5px 10px; border: 1px solid #323743; border-radius: 999px;
            background: rgb(28 31 38 / .92); color: #eceef2; font: 12px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 4px 16px rgb(0 0 0 / .35); cursor: pointer; opacity: .9; transition: opacity 120ms; }
        button:hover, button:focus-visible { opacity: 1; }
        button:focus-visible { outline: 2px solid #f0c768; outline-offset: 2px; }
        .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #8b93a3; }
        [data-state="earning"] .dot { background: #5cc98a; }
        [data-state="spending"] .dot { background: #f0c768; }
        [data-state="warning"] { border-color: #f0c768; }
        [data-state="warning"] .dot { background: #f08a68; }
        b { font-weight: 600; font-variant-numeric: tabular-nums; }
        .label { overflow: hidden; color: #b4bac6; white-space: nowrap; text-overflow: ellipsis; }
        [data-collapsed="true"] { padding: 5px 10px; }
        [data-collapsed="true"] .label { display: none; }
        .announce { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }`;

    // A small pill in the bottom left corner. Clicking it folds it down to the dot and the time.
    function createIndicator( doc, { isCollapsed, onToggle } ) {
        const host = doc.createElement( 'div' );
        host.id = INDICATOR_ID;
        const shadow = host.attachShadow( { mode: 'closed' } );
        const style = doc.createElement( 'style' );
        style.textContent = INDICATOR_STYLE;
        const button = doc.createElement( 'button' );
        button.type = 'button';
        const dot = doc.createElement( 'span' );
        dot.className = 'dot';
        const time = doc.createElement( 'b' );
        const label = doc.createElement( 'span' );
        label.className = 'label';
        const announcer = doc.createElement( 'span' );
        announcer.className = 'announce';
        announcer.setAttribute( 'role', 'status' );
        button.append( dot, time, label );
        shadow.append( style, button, announcer );
        let collapsed = isCollapsed;
        let shown = null;

        function render() {
            if ( !shown ) return;
            button.dataset.state = shown.state;
            button.dataset.collapsed = String( collapsed );
            time.textContent = shown.time;
            label.textContent = shown.label;
            const name = `${earnedTime.LABELS.feature}: ${shown.time} ${shown.label}`;
            button.title = name;
            button.setAttribute( 'aria-label', `${name}. ${collapsed ? 'Show more' : 'Show less'}` );
        }

        button.addEventListener( 'click', () => {
            collapsed = !collapsed;
            render();
            onToggle( collapsed );
        } );

        return {
            show( state ) {
                shown = state;
                render();
                if ( !host.isConnected ) ( doc.body || doc.documentElement ).append( host );
            },
            announce( text ) {
                announcer.textContent = text;
            },
            setCollapsed( value ) {
                collapsed = value;
                render();
            },
            remove() {
                host.remove();
            }
        };
    }

    function createTracker( {
        win = window,
        clock = () => performance.now(),
        send = message => chrome.runtime.sendMessage( message ),
        storage = chrome.storage
    } = {} ) {
        let groups = [];
        let blockedUrls = [];
        let isOn = true;
        let lastInputAt = clock();
        let checkedAt = clock();
        let reportedAt = clock();
        let frontMs = 0;
        let miniMs = 0;
        let isCounting = false;
        let page = null;
        let hasReported = false;
        let hasWarned = false;
        let timer = null;
        let indicator = null;
        let isCollapsed = false;

        const noteInput = () => { lastInputAt = clock(); };
        const flush = () => {
            if ( frontMs + miniMs > 0 ) report();
        };
        const flushWhenHidden = () => {
            if ( win.document.visibilityState === 'hidden' ) flush();
        };

        function getRole() {
            return isOn ? earnedTime.findSiteGroups( win.location.href, groups, blockedUrls )?.role || null : null;
        }

        function getIndicator() {
            indicator ||= createIndicator( win.document, {
                isCollapsed,
                onToggle( collapsed ) {
                    isCollapsed = collapsed;
                    storage.local.set( { [ COLLAPSED_KEY ]: collapsed } )
                        .catch( error => console.error( 'Infinity Gauntlet: Could not save the indicator size:', error ) );
                }
            } );
            return indicator;
        }

        function hideIndicator() {
            indicator?.remove();
            page = null;
        }

        function stop() {
            clearInterval( timer );
            timer = null;
            for ( const type of INPUT_EVENTS ) win.removeEventListener( type, noteInput, true );
            win.removeEventListener( 'blur', flush );
            win.document.removeEventListener( 'visibilitychange', flushWhenHidden );
            hideIndicator();
        }

        // What the page shows between reports, counting the seconds the worker hasn't heard about yet.
        function getShownBalance() {
            const pendingMs = frontMs + miniMs;
            if ( page.role === 'earn' ) return page.balanceMs + pendingMs * page.rate;
            return Math.max( 0, page.remainingMs - pendingMs );
        }

        function showPage() {
            if ( !page ) return;
            const balanceMs = getShownBalance();
            const isWarning = page.role === 'spend' && balanceMs > 0 && balanceMs <= earnedTime.WARNING_MS;
            getIndicator().show( describeIndicator( { role: page.role, balanceMs, groups: page.groups, isCounting, isWarning } ) );
            followWarning( isWarning, balanceMs );
        }

        function followWarning( isWarning, balanceMs ) {
            if ( balanceMs > earnedTime.WARNING_MS * 1.5 ) hasWarned = false;
            if ( !isWarning || hasWarned ) return;
            hasWarned = true;
            indicator.setCollapsed( false );
            indicator.announce( `About a minute left. ${describeWarning( balanceMs, page.groups )}` );
        }

        function follow( answer ) {
            if ( !answer?.success || !answer.role || answer.isAsking ) {
                hideIndicator();
                return;
            }
            page = answer;
            showPage();
        }

        async function report() {
            const activeMs = Math.round( frontMs + miniMs );
            const miniPlayerMs = Math.round( miniMs );
            frontMs = 0;
            miniMs = 0;
            reportedAt = clock();
            hasReported = true;
            try {
                follow( await send( { type: 'recordActivity', url: win.location.href, activeMs, miniPlayerMs } ) );
            } catch ( error ) {
                // Reloading or removing the extension cuts this page off for good.
                if ( !chrome.runtime?.id ) stop();
                else console.error( 'Infinity Gauntlet: Could not report earned time:', error );
            }
        }

        function getReportInterval() {
            return page?.role === 'spend' && page.remainingMs <= LAST_SECONDS_MS ? CHECK_INTERVAL_MS : REPORT_INTERVAL_MS;
        }

        function check() {
            const now = clock();
            const step = Math.min( now - checkedAt, LONGEST_STEP_MS );
            checkedAt = now;
            if ( !getRole() ) {
                frontMs = 0;
                miniMs = 0;
                hideIndicator();
                return null;
            }
            const activity = getActivity( { win, now, lastInputAt } );
            isCounting = Boolean( activity );
            if ( activity === 'mini' ) miniMs += step;
            if ( activity === 'front' ) frontMs += step;
            // The first report only reads the balance, so the page can show it at once.
            if ( !hasReported || frontMs + miniMs > 0 && now - reportedAt >= getReportInterval() ) return report();
            showPage();
            return null;
        }

        // Without any groups nothing runs, so pages pay nothing for a feature that isn't used.
        function followSettings( settings ) {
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
            win.addEventListener( 'blur', flush );
            win.document.addEventListener( 'visibilitychange', flushWhenHidden );
            timer = setInterval( check, CHECK_INTERVAL_MS );
        }

        const keys = [ earnedTime.GROUPS_KEY, earnedTime.BLOCK_LIST_KEY, toolState.getToolKey( TOOL_ID ) ];

        async function load() {
            const [ settings, local ] = await Promise.all( [ storage.sync.get( keys ), storage.local.get( [ COLLAPSED_KEY ] ) ] );
            isCollapsed = local?.[ COLLAPSED_KEY ] === true;
            followSettings( settings );
        }

        function handleChange( changes, areaName ) {
            if ( areaName === 'local' && COLLAPSED_KEY in changes ) {
                isCollapsed = changes[ COLLAPSED_KEY ].newValue === true;
                indicator?.setCollapsed( isCollapsed );
            }
            // Another tab or the mini player changed the balance this page shows. A page with its own seconds to
            // report waits for its next report, or each report would set off another.
            const isIdle = frontMs + miniMs === 0;
            if ( areaName === 'local' && earnedTime.BALANCES_KEY in changes && page && isIdle && win.document.visibilityState === 'visible' ) {
                return report();
            }
            if ( areaName !== 'sync' || !keys.some( key => key in changes ) ) return null;
            return load().catch( error => console.error( 'Infinity Gauntlet: Could not read earned time groups:', error ) );
        }

        return { load, handleChange, check, stop, follow: followSettings };
    }

    if ( typeof module === 'undefined' ) {
        const tracker = createTracker();
        tracker.load().catch( error => console.error( 'Infinity Gauntlet: Could not read earned time groups:', error ) );
        chrome.storage.onChanged.addListener( tracker.handleChange );
    }

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = { createTracker, getActivity, describeWarning, describeIndicator, IDLE_AFTER_MS, INDICATOR_ID };
    }
} )();
