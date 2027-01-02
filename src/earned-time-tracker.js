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
    const QUESTION_ID = 'infinity-gauntlet-spend-question';
    const ICON_PATH = 'assets/icons/gauntlet-192.png';
    // Inline and important, so the page's own styles can't hide or shrink the question.
    const QUESTION_HOST_STYLE = [
        'all: initial', 'position: fixed', 'inset: 0', 'z-index: 2147483647', 'display: block', 'visibility: visible',
        'opacity: 1', 'pointer-events: auto', 'transform: none', 'filter: none', 'clip-path: none'
    ].map( rule => `${rule} !important` ).join( '; ' );
    const COLLAPSED_KEY = 'earnedTimeIndicatorCollapsed';
    const POSITIONS_KEY = earnedTime.INDICATOR_POSITIONS_KEY;
    const EDGE_PX = 12;
    // A press that moves less than this is still a click, which folds or unfolds the pill.
    const DRAG_THRESHOLD_PX = 4;
    const KEY_STEP_PX = 10;
    const KEY_BIG_STEP_PX = 50;
    // Two clicks this soon after a drag are the drag's own end, not a request to go back to the corner. The first
    // click of a double-click folds the pill, which can slide the \u00d7 under the second.
    const DOUBLE_CLICK_MS = 500;
    // Bottom left. Positions are shares of the room left around the pill, so it stays inside a resized window.
    const HOME_POSITION = Object.freeze( { x: 0, y: 1 } );
    const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
    const ARROWS = { ArrowLeft: [ -1, 0 ], ArrowRight: [ 1, 0 ], ArrowUp: [ 0, -1 ], ArrowDown: [ 0, 1 ] };

    function isPlaying( video ) {
        return Boolean( video ) && !video.paused && !video.ended && video.readyState > 2;
    }

    // A lesson in another site's frame is a canvas here that acts like its video. See cantrill-player.js.
    function isPlayingIn( doc ) {
        return [ ...doc.querySelectorAll( 'video, canvas' ) ].some( isPlaying );
    }

    // The extension's mini player, or the browser's own, keeps playing while another tab is in front.
    function isPlayingInMiniPlayer( win ) {
        const popout = win.documentPictureInPicture?.window;
        return ( Boolean( popout ) && !popout.closed && isPlayingIn( popout.document ) ) ||
            isPlaying( win.document.pictureInPictureElement );
    }

    // A lesson that plays in another site's frame has a stand-in here that passes pause and play on to the frame,
    // and it moves to the mini player's window while that is open. See cantrill-player.js.
    function findPausableMedia( win ) {
        const popout = win.documentPictureInPicture?.window;
        const docs = popout && !popout.closed ? [ win.document, popout.document ] : [ win.document ];
        return docs.flatMap( doc => [ ...doc.querySelectorAll( 'video, audio, canvas' ) ] )
            .filter( media => typeof media.pause === 'function' );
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
        return groups.map( group => `${group.name} ${earnedTime.formatSignedBalance( group.balanceMs )}` ).join( ', ' );
    }

    function describeWarning( remainingMs, groups ) {
        const total = `${earnedTime.formatBalance( remainingMs )} of ${earnedTime.LABELS.earnedTime} left on this site.`;
        const shares = ( groups || [] ).filter( group => group.balanceMs > 0 );
        if ( ( groups || [] ).length < 2 || shares.length === 0 ) return total;
        return `${total} ${describeShares( shares )}.`;
    }

    // Below zero, a Spend site is spending an open loan, and an Earn site is paying one back.
    function getTone( role, balanceMs ) {
        if ( !earnedTime.isOwing( balanceMs ) ) return null;
        return role === 'spend' ? 'borrowed' : 'owed';
    }

    // `balanceMs` is the one signed figure the page shows.
    function describeIndicator( { role, balanceMs, groups, isCounting, isWarning } ) {
        const time = earnedTime.formatSignedBalance( balanceMs );
        const tone = getTone( role, balanceMs );
        if ( role === 'earn' ) {
            const owed = tone ? ` \u00b7 ${earnedTime.LABELS.owed}` : '';
            return { state: isCounting ? 'earning' : 'paused', time, tone, label: `${isCounting ? 'Earning' : 'Paused'} \u00b7 ${groups[ 0 ].name}${owed}` };
        }
        const where = groups.length > 1 ? describeShares( groups ) : groups[ 0 ].name;
        const state = isWarning ? 'warning' : isCounting ? 'spending' : 'paused';
        const left = isWarning ? 'About a minute left' : tone ? earnedTime.LABELS.borrowed : 'left';
        return { state, time, tone, label: `${left} \u00b7 ${where}` };
    }

    const INDICATOR_STYLE = `
        :host { all: initial; }
        .badge { position: fixed; z-index: 2147483647; left: 12px; bottom: 12px; display: flex; max-width: min(360px, calc(100vw - 24px)); }
        .pill { display: flex; touch-action: none; align-items: center; gap: 8px; min-width: 0;
            margin: 0; padding: 5px 12px 5px 10px; border: 1px solid #323743; border-radius: 999px;
            background: rgb(28 31 38 / .92); color: #eceef2; font: 12px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 4px 16px rgb(0 0 0 / .35); cursor: pointer; opacity: .9; transition: opacity 120ms; }
        .pill:hover, .pill:focus-visible { opacity: 1; }
        [data-dragging="true"] .pill { cursor: grabbing; opacity: 1; transition: none; }
        button:focus-visible { outline: 2px solid #f0c768; outline-offset: 2px; }
        /* The padding on the pill's side bridges the gap, so the pointer can reach the \u00d7 without losing hover. */
        .close { position: absolute; top: 50%; left: 100%; display: grid; place-items: center; width: 28px; height: 28px; margin: -14px 0 0;
            padding: 0 0 0 6px; border: 0; background: none; color: #b4bac6; cursor: pointer; opacity: 0; pointer-events: none; transition: opacity 120ms; }
        [data-side="left"] .close { left: auto; right: 100%; padding: 0 6px 0 0; }
        .close span { display: grid; place-items: center; width: 22px; height: 22px; border: 1px solid #323743; border-radius: 50%;
            background: rgb(28 31 38 / .92); box-shadow: 0 4px 16px rgb(0 0 0 / .35); }
        .close:hover { color: #eceef2; }
        .close svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
        .badge:hover .close, .badge:focus-within .close { opacity: 1; pointer-events: auto; }
        [data-dragging="true"] .close { opacity: 0; pointer-events: none; }
        .close:focus-visible { outline: none; }
        .close:focus-visible span { outline: 2px solid #f0c768; outline-offset: 1px; }
        .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #8b93a3; }
        [data-state="earning"] .dot { background: #5cc98a; }
        [data-state="spending"] .dot { background: #f0c768; }
        [data-state="warning"] { border-color: #f0c768; }
        [data-state="warning"] .dot { background: #f08a68; }
        [data-tone="owed"] b { color: #ff9389; }
        [data-tone="borrowed"] b { color: #f0c768; }
        b { font-weight: 600; font-variant-numeric: tabular-nums; }
        .label { overflow: hidden; color: #b4bac6; white-space: nowrap; text-overflow: ellipsis; }
        [data-collapsed="true"] { padding: 5px 10px; }
        [data-collapsed="true"] .label { display: none; }
        .announce { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }`;

    const QUESTION_STYLE = `
        .scrim { position: fixed; inset: 0; display: grid; place-items: center; padding: 16px; box-sizing: border-box;
            background: rgb(14 16 21 / .55);
            backdrop-filter: blur(48px) saturate(1.5) brightness(.6); -webkit-backdrop-filter: blur(48px) saturate(1.5) brightness(.6);
            font: 14px/20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #eceef2; }
        .card { box-sizing: border-box; width: min(380px, 100%); display: grid; gap: 16px; padding: 24px; border: 1px solid #323743;
            border-radius: 14px; background: #1c1f26; box-shadow: 0 20px 60px rgb(0 0 0 / .6); outline: none; }
        .head { display: flex; align-items: center; gap: 12px; }
        .head img { width: 40px; height: 40px; flex: none; }
        h2 { margin: 0; font-size: 17px; line-height: 22px; font-weight: 650; overflow-wrap: anywhere; }
        .muted { color: #aab1be; font-size: 13px; line-height: 18px; }
        .time { margin: 0; font-size: 40px; line-height: 44px; font-weight: 650; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
        .time .unit { font-size: 22px; font-weight: 600; letter-spacing: 0; }
        ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
        li { display: flex; justify-content: space-between; gap: 12px; color: #aab1be; font-size: 13px; line-height: 18px; }
        .owed, li b.owed { color: #ff9389; }
        .borrowed, li b.borrowed { color: #f0c768; }
        .problem { margin: 0; color: #ff9389; font-size: 13px; line-height: 18px; }
        [hidden] { display: none !important; }
        li b { color: #eceef2; font-weight: 600; font-variant-numeric: tabular-nums; }
        .actions { display: flex; gap: 8px; }
        button { flex: 1; min-height: 36px; margin: 0; padding: 0 14px; border: 1px solid transparent; border-radius: 6px;
            background: transparent; color: #eceef2; font: 600 14px/20px inherit; font-family: inherit; cursor: pointer; }
        button:hover { background: #272b34; }
        button.primary { border-color: #e9b949; background: #e9b949; color: #1d1605; }
        button.primary:hover { filter: brightness(1.06); }
        button:focus-visible { outline: 2px solid #8ab4ff; outline-offset: 2px; }`;

    function createPart( doc, tag, { className, text, children = [] } = {} ) {
        const element = doc.createElement( tag );
        if ( className ) element.className = className;
        if ( text !== undefined ) element.textContent = text;
        element.append( ...children );
        return element;
    }

    // "1 hr 35 mins 5 secs" with its numbers large and its units small, reading the same as everywhere else in words.
    function createDuration( doc, ms ) {
        return earnedTime.getDurationParts( ms ).flatMap( ( { value, unit }, index ) => [
            `${index > 0 ? ' ' : ''}${value}`, createPart( doc, 'span', { className: 'unit', text: ` ${unit}` } )
        ] );
    }

    // A group's share: its amount, said as borrowed or owed below zero, as on the group's own header.
    function createShare( doc, group ) {
        const { word, amount, tone } = earnedTime.describeBalanceWords( group.balanceMs, { isBorrowing: group.loanMs > 0 } );
        const figure = createPart( doc, 'b', { className: tone || undefined, text: amount } );
        const value = createPart( doc, 'span', { children: tone ? [ `${word} `, figure ] : [ figure ] } );
        return createPart( doc, 'li', { children: [ createPart( doc, 'span', { text: group.name } ), value ] } );
    }

    // Asks before a Spend site uses earned time, over the page itself. Pages can't reach into it, remove it
    // for good or move focus out of it; nothing is spent and media stays paused until Continue.
    function createSpendQuestion( doc, { site, iconUrl, onContinue, onLeave } ) {
        const view = doc.defaultView;
        const host = doc.createElement( 'div' );
        host.id = QUESTION_ID;
        const shadow = host.attachShadow( { mode: 'closed' } );
        const style = createPart( doc, 'style', { text: QUESTION_STYLE } );
        const icon = doc.createElement( 'img' );
        icon.alt = '';
        if ( iconUrl ) icon.src = iconUrl;
        const heading = createPart( doc, 'h2', { text: site } );
        heading.id = 'question-heading';
        const time = createPart( doc, 'p', { className: 'time' } );
        const under = createPart( doc, 'div', { className: 'muted', text: 'left to spend' } );
        const shares = createPart( doc, 'ul' );
        const problem = createPart( doc, 'p', { className: 'problem' } );
        problem.setAttribute( 'role', 'alert' );
        problem.hidden = true;
        const leave = createPart( doc, 'button', { text: 'Go back' } );
        const proceed = createPart( doc, 'button', { className: 'primary', text: 'Continue' } );
        for ( const button of [ leave, proceed ] ) button.type = 'button';
        const card = createPart( doc, 'div', { className: 'card', children: [
            createPart( doc, 'div', { className: 'head', children: [
                icon, createPart( doc, 'div', { children: [ heading, createPart( doc, 'div', { className: 'muted', text: 'uses earned time' } ) ] } )
            ] } ),
            createPart( doc, 'div', { children: [ time, under ] } ),
            shares,
            problem,
            createPart( doc, 'div', { className: 'actions', children: [ leave, proceed ] } )
        ] } );
        card.setAttribute( 'role', 'dialog' );
        card.setAttribute( 'aria-modal', 'true' );
        card.setAttribute( 'aria-labelledby', heading.id );
        card.tabIndex = -1;
        shadow.append( style, createPart( doc, 'div', { className: 'scrim', children: [ card ] } ) );
        const buttons = [ leave, proceed ];
        let isBusy = false;

        function attach() {
            if ( host.getAttribute( 'style' ) !== QUESTION_HOST_STYLE ) host.setAttribute( 'style', QUESTION_HOST_STYLE );
            for ( const name of [ ...host.getAttributeNames() ] ) {
                if ( name !== 'id' && name !== 'style' ) host.removeAttribute( name );
            }
            if ( host.isConnected ) return;
            doc.documentElement.append( host );
            focusInside();
        }

        const watcher = new view.MutationObserver( attach );

        function focusInside() {
            if ( !buttons.includes( shadow.activeElement ) ) proceed.focus();
        }

        async function choose( action ) {
            if ( isBusy ) return;
            isBusy = true;
            problem.hidden = true;
            for ( const button of buttons ) button.disabled = true;
            try {
                await action();
            } catch ( error ) {
                console.error( 'Infinity Gauntlet: Could not answer the earned time question:', error );
                problem.textContent = 'That didn\u2019t work. Try again.';
                problem.hidden = false;
            } finally {
                isBusy = false;
                for ( const button of buttons ) button.disabled = false;
            }
        }

        leave.addEventListener( 'click', () => choose( onLeave ) );
        proceed.addEventListener( 'click', () => choose( onContinue ) );
        card.addEventListener( 'keydown', event => {
            if ( event.key !== 'Tab' ) return;
            event.preventDefault();
            const index = buttons.indexOf( shadow.activeElement );
            buttons[ ( index + ( event.shiftKey ? -1 : 1 ) + buttons.length ) % buttons.length ].focus();
        } );
        // The page hears no keys, scrolling or focus while the question is open, and Escape does nothing.
        const stopKey = event => {
            if ( event.target === host && event.key !== 'Escape' ) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if ( event.target !== host ) proceed.focus();
        };
        const keepFocus = event => {
            if ( event.target !== host ) proceed.focus();
        };
        const stopScroll = event => event.preventDefault();
        for ( const type of [ 'keydown', 'keyup', 'keypress' ] ) host.addEventListener( type, event => event.stopPropagation() );

        function render( { remainingMs, balanceMs = remainingMs, groups } ) {
            const isBorrowed = earnedTime.isOwing( balanceMs );
            time.replaceChildren( ...createDuration( doc, balanceMs ) );
            time.classList.toggle( 'borrowed', isBorrowed );
            const limitMs = groups.reduce( ( total, group ) => total + ( group.loanMs || 0 ), 0 );
            under.textContent = isBorrowed
                ? `${earnedTime.LABELS.borrowed} \u00b7 limit ${earnedTime.formatDurationWords( limitMs )}`
                : 'left to spend';
            shares.replaceChildren( ...( groups.length > 1 ? groups.map( group => createShare( doc, group ) ) : [] ) );
            shares.hidden = groups.length < 2;
        }

        return {
            show( answer ) {
                render( answer );
                if ( host.isConnected ) return;
                attach();
                watcher.observe( doc.documentElement, { childList: true } );
                watcher.observe( host, { attributes: true } );
                for ( const type of [ 'keydown', 'keyup', 'keypress' ] ) view.addEventListener( type, stopKey, true );
                view.addEventListener( 'focusin', keepFocus, true );
                host.addEventListener( 'wheel', stopScroll, { passive: false } );
                host.addEventListener( 'touchmove', stopScroll, { passive: false } );
                focusInside();
            },
            isShown: () => host.isConnected,
            remove() {
                watcher.disconnect();
                for ( const type of [ 'keydown', 'keyup', 'keypress' ] ) view.removeEventListener( type, stopKey, true );
                view.removeEventListener( 'focusin', keepFocus, true );
                host.remove();
            }
        };
    }

    function clampShare( value ) {
        return Math.round( Math.min( 1, Math.max( 0, value ) ) * 10000 ) / 10000;
    }

    function readPosition( value ) {
        return Number.isFinite( value?.x ) && Number.isFinite( value?.y ) ? { x: clampShare( value.x ), y: clampShare( value.y ) } : null;
    }

    function createCloseIcon( doc ) {
        const svg = doc.createElementNS( SVG_NAMESPACE, 'svg' );
        svg.setAttribute( 'viewBox', '0 0 24 24' );
        svg.setAttribute( 'aria-hidden', 'true' );
        const path = doc.createElementNS( SVG_NAMESPACE, 'path' );
        path.setAttribute( 'd', 'M6.500 6.500l11 11M17.500 6.500l-11 11' );
        svg.append( path );
        return svg;
    }

    // A small pill, in the bottom left corner until it is dragged elsewhere. Clicking it folds it down to the
    // dot and the time; double-clicking sends it back to the corner. An \u00d7 beside it on hover or focus hides it.
    function createIndicator( doc, { isCollapsed, position: startPosition, onToggle, onMove, onClose } ) {
        const view = doc.defaultView;
        const host = doc.createElement( 'div' );
        host.id = INDICATOR_ID;
        const shadow = host.attachShadow( { mode: 'closed' } );
        const style = doc.createElement( 'style' );
        style.textContent = INDICATOR_STYLE;
        const badge = doc.createElement( 'div' );
        badge.className = 'badge';
        const button = doc.createElement( 'button' );
        button.type = 'button';
        button.className = 'pill';
        const close = doc.createElement( 'button' );
        close.type = 'button';
        close.className = 'close';
        close.title = 'Hide until the page is reloaded';
        close.setAttribute( 'aria-label', `Hide the ${earnedTime.LABELS.feature.toLowerCase()} badge until the page is reloaded` );
        const closeMark = doc.createElement( 'span' );
        closeMark.append( createCloseIcon( doc ) );
        close.append( closeMark );
        const dot = doc.createElement( 'span' );
        dot.className = 'dot';
        const time = doc.createElement( 'b' );
        const label = doc.createElement( 'span' );
        label.className = 'label';
        const announcer = doc.createElement( 'span' );
        announcer.className = 'announce';
        announcer.setAttribute( 'role', 'status' );
        button.append( dot, time, label );
        badge.append( button, close );
        shadow.append( style, badge, announcer );
        let collapsed = isCollapsed;
        let shown = null;
        let position = startPosition || HOME_POSITION;
        let drag = null;
        let wasDragged = false;
        let draggedAt = -Infinity;
        let clickedAt = -Infinity;

        function getRoom() {
            const { width, height } = badge.getBoundingClientRect();
            return {
                width: Math.max( 0, view.innerWidth - width - 2 * EDGE_PX ),
                height: Math.max( 0, view.innerHeight - height - 2 * EDGE_PX )
            };
        }

        function place() {
            const room = getRoom();
            badge.style.left = `${EDGE_PX + position.x * room.width}px`;
            badge.style.top = `${EDGE_PX + position.y * room.height}px`;
            badge.style.bottom = 'auto';
            badge.dataset.side = position.x > 0.5 ? 'left' : 'right';
        }

        function moveTo( left, top ) {
            const room = getRoom();
            position = {
                x: room.width > 0 ? clampShare( ( left - EDGE_PX ) / room.width ) : 0,
                y: room.height > 0 ? clampShare( ( top - EDGE_PX ) / room.height ) : 1
            };
            place();
        }

        function getCorner() {
            const room = getRoom();
            return { left: EDGE_PX + position.x * room.width, top: EDGE_PX + position.y * room.height };
        }

        // Folding, unfolding or a longer label keeps the pill's nearer side where it was.
        function keepNearerSide( update ) {
            const before = host.isConnected ? { ...getCorner(), width: badge.getBoundingClientRect().width } : null;
            update();
            if ( !before ) return place();
            const { width } = badge.getBoundingClientRect();
            return moveTo( position.x > 0.5 ? before.left + before.width - width : before.left, before.top );
        }

        function render() {
            if ( shown ) keepNearerSide( fill );
        }

        function fill() {
            button.dataset.state = shown.state;
            button.dataset.tone = shown.tone || '';
            button.dataset.collapsed = String( collapsed );
            time.textContent = shown.time;
            label.textContent = shown.label;
            const name = `${earnedTime.LABELS.feature}: ${shown.time} ${shown.label}`;
            button.title = name;
            button.setAttribute( 'aria-label', `${name}. ${collapsed ? 'Show more' : 'Show less'}. Arrow keys move it.` );
        }

        button.addEventListener( 'pointerdown', event => {
            if ( event.button !== 0 ) return;
            wasDragged = false;
            drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, ...getCorner(), isMoving: false };
            button.setPointerCapture?.( event.pointerId );
        } );
        button.addEventListener( 'pointermove', event => {
            if ( !drag || event.pointerId !== drag.pointerId ) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            if ( !drag.isMoving && Math.hypot( dx, dy ) < DRAG_THRESHOLD_PX ) return;
            drag.isMoving = true;
            badge.dataset.dragging = 'true';
            moveTo( drag.left + dx, drag.top + dy );
        } );
        const endDrag = event => {
            if ( !drag || event.pointerId !== drag.pointerId ) return;
            wasDragged = drag.isMoving;
            drag = null;
            delete badge.dataset.dragging;
            if ( !wasDragged ) return;
            draggedAt = event.timeStamp;
            onMove( position );
        };
        button.addEventListener( 'pointerup', endDrag );
        button.addEventListener( 'pointercancel', endDrag );

        button.addEventListener( 'click', event => {
            clickedAt = event.timeStamp;
            if ( wasDragged ) {
                wasDragged = false;
                return;
            }
            collapsed = !collapsed;
            render();
            onToggle( collapsed );
        } );
        // The two clicks before it have folded and unfolded the pill, so only its place changes.
        badge.addEventListener( 'dblclick', event => {
            if ( event.timeStamp - draggedAt < DOUBLE_CLICK_MS ) return;
            position = HOME_POSITION;
            place();
            onMove( null );
        } );
        button.addEventListener( 'keydown', event => {
            const arrow = ARROWS[ event.key ];
            if ( !arrow ) return;
            event.preventDefault();
            event.stopPropagation();
            const step = event.shiftKey ? KEY_BIG_STEP_PX : KEY_STEP_PX;
            const { left, top } = getCorner();
            moveTo( left + arrow[ 0 ] * step, top + arrow[ 1 ] * step );
            onMove( position );
        } );
        close.addEventListener( 'click', event => {
            if ( event.timeStamp - clickedAt >= DOUBLE_CLICK_MS ) onClose();
        } );

        return {
            show( state ) {
                const isNew = !host.isConnected;
                if ( isNew ) {
                    ( doc.body || doc.documentElement ).append( host );
                    view.addEventListener( 'resize', place );
                }
                shown = state;
                if ( isNew ) {
                    fill();
                    place();
                } else render();
            },
            announce( text ) {
                announcer.textContent = text;
            },
            setCollapsed( value ) {
                collapsed = value;
                render();
            },
            setPosition( value ) {
                position = value || HOME_POSITION;
                place();
            },
            remove() {
                view.removeEventListener( 'resize', place );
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
        let position = null;
        // Closing the badge lasts until the page is reloaded; moving within a single-page site keeps it closed.
        let isClosed = false;
        let isClosedInLastMinute = false;
        const site = win.location.hostname || win.location.origin;
        let question = null;
        let isAsking = false;
        let reportedHref = null;
        const pausedMedia = new Set();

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
                position,
                onToggle( collapsed ) {
                    isCollapsed = collapsed;
                    storage.local.set( { [ COLLAPSED_KEY ]: collapsed } )
                        .catch( error => console.error( 'Infinity Gauntlet: Could not save the indicator size:', error ) );
                },
                onMove( moved ) {
                    position = moved;
                    savePosition( moved ).catch( error => console.error( 'Infinity Gauntlet: Could not save the indicator place:', error ) );
                },
                onClose() {
                    isClosed = true;
                    isClosedInLastMinute = isInLastMinute( getLeftMs() );
                    indicator.remove();
                }
            } );
            return indicator;
        }

        // Each site keeps its own place, since pages put their own controls in different corners.
        async function savePosition( moved ) {
            const positions = { ...( await storage.local.get( [ POSITIONS_KEY ] ) )?.[ POSITIONS_KEY ] };
            if ( moved ) positions[ site ] = moved;
            else delete positions[ site ];
            await storage.local.set( { [ POSITIONS_KEY ]: positions } );
        }

        function hideIndicator() {
            indicator?.remove();
            page = null;
        }

        function pauseMedia() {
            for ( const media of findPausableMedia( win ) ) {
                if ( media.paused ) continue;
                media.pause();
                pausedMedia.add( media );
            }
        }

        // On a Spend site media waits for the worker to say this tab may spend: until its first answer, while the
        // page asks, and once nothing is left.
        function isHoldingMedia() {
            return isAsking || ( getRole() === 'spend' && !( page?.role === 'spend' && page.remainingMs > 0 ) );
        }

        const holdPlayback = event => {
            if ( !isHoldingMedia() || !event.target?.pause ) return;
            event.target.pause();
            pausedMedia.add( event.target );
        };

        function resumeMedia() {
            for ( const media of pausedMedia ) {
                media.play?.()?.catch?.( () => { } );
            }
            pausedMedia.clear();
        }

        function getQuestion() {
            question ||= createSpendQuestion( win.document, {
                site: site.replace( /^www\./, '' ),
                iconUrl: chrome.runtime?.getURL?.( ICON_PATH ),
                async onContinue() {
                    const answer = await send( { type: 'confirmSpend' } );
                    if ( !answer?.success ) throw new Error( answer?.error || 'The worker did not confirm' );
                    stopAsking();
                    await report();
                },
                async onLeave() {
                    await send( { type: 'goBack' } );
                }
            } );
            return question;
        }

        function ask( answer ) {
            isAsking = true;
            hideIndicator();
            pauseMedia();
            getQuestion().show( answer );
        }

        function stopAsking() {
            isAsking = false;
            question?.remove();
        }

        function stop() {
            clearInterval( timer );
            timer = null;
            for ( const type of INPUT_EVENTS ) win.removeEventListener( type, noteInput, true );
            win.removeEventListener( 'blur', flush );
            win.document.removeEventListener( 'visibilitychange', flushWhenHidden );
            win.document.removeEventListener( 'play', holdPlayback, true );
            hideIndicator();
            stopAsking();
            resumeMedia();
        }

        // What the page shows between reports, counting the seconds the worker hasn't heard about yet.
        function getShownBalance() {
            const pendingMs = frontMs + miniMs;
            if ( page.role === 'earn' ) {
                return page.balanceMs + pendingMs * page.rate;
            }
            // Never past what can be spent: the worker blocks the tab there.
            return ( page.balanceMs ?? page.remainingMs ) - Math.min( pendingMs, Math.max( 0, page.remainingMs ) );
        }

        function isSpentOut() {
            return page?.role === 'spend' && !isAsking && page.remainingMs - frontMs - miniMs <= 0;
        }

        function getLeftMs() {
            return page?.role === 'spend' ? page.remainingMs - frontMs - miniMs : null;
        }

        // On a Spend site the last minute before the block: 0:00, or the loan's limit.
        function isInLastMinute( leftMs ) {
            return leftMs !== null && leftMs <= earnedTime.WARNING_MS;
        }

        // A closed badge comes back for a Spend site's last minute, unless it was closed during that minute.
        function isBadgeWanted( leftMs ) {
            if ( leftMs !== null && leftMs > earnedTime.WARNING_MS * 1.5 ) isClosedInLastMinute = false;
            return !isClosed || ( isInLastMinute( leftMs ) && !isClosedInLastMinute );
        }

        function showPage() {
            if ( !page ) return;
            const balanceMs = getShownBalance();
            const leftMs = getLeftMs();
            const isWarning = leftMs > 0 && leftMs <= earnedTime.WARNING_MS;
            if ( !isBadgeWanted( leftMs ) ) {
                indicator?.remove();
                return;
            }
            getIndicator().show( describeIndicator( { role: page.role, balanceMs, groups: page.groups, isCounting, isWarning } ) );
            followWarning( isWarning, leftMs ?? 0 );
        }

        function followWarning( isWarning, leftMs ) {
            if ( leftMs > earnedTime.WARNING_MS * 1.5 ) hasWarned = false;
            if ( !isWarning || hasWarned ) return;
            hasWarned = true;
            indicator.setCollapsed( false );
            indicator.announce( `About a minute left. ${describeWarning( leftMs, page.groups )}` );
        }

        function follow( answer ) {
            if ( answer?.success && answer.isAsking && answer.remainingMs > 0 ) {
                ask( answer );
                return;
            }
            stopAsking();
            if ( !answer?.success || !answer.role || answer.isAsking ) {
                hideIndicator();
                if ( !isHoldingMedia() ) resumeMedia();
                return;
            }
            page = answer;
            showPage();
            if ( isHoldingMedia() ) pauseMedia();
            else resumeMedia();
        }

        async function report() {
            const activeMs = Math.round( frontMs + miniMs );
            const miniPlayerMs = Math.round( miniMs );
            frontMs = 0;
            miniMs = 0;
            reportedAt = clock();
            hasReported = true;
            reportedHref = win.location.href;
            try {
                follow( await send( { type: 'recordActivity', url: reportedHref, activeMs, miniPlayerMs } ) );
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
                stopAsking();
                resumeMedia();
                return null;
            }
            if ( isHoldingMedia() ) pauseMedia();
            const activity = getActivity( { win, now, lastInputAt } );
            isCounting = Boolean( activity );
            if ( activity === 'mini' ) miniMs += step;
            if ( activity === 'front' ) frontMs += step;
            // The first report on each address only reads the balance, so the page can show it, or ask, at once.
            const isNewAddress = win.location.href !== reportedHref;
            const isDue = now - reportedAt >= getReportInterval() || isSpentOut();
            if ( !hasReported || isNewAddress || frontMs + miniMs > 0 && isDue ) return report();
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
            win.document.addEventListener( 'play', holdPlayback, true );
            timer = setInterval( check, CHECK_INTERVAL_MS );
            check();
        }

        const keys = [ earnedTime.GROUPS_KEY, earnedTime.BLOCK_LIST_KEY, toolState.getToolKey( TOOL_ID ) ];

        async function load() {
            const [ settings, local ] = await Promise.all( [ storage.sync.get( keys ), storage.local.get( [ COLLAPSED_KEY, POSITIONS_KEY ] ) ] );
            isCollapsed = local?.[ COLLAPSED_KEY ] === true;
            position = readPosition( local?.[ POSITIONS_KEY ]?.[ site ] );
            followSettings( settings );
        }

        function handleChange( changes, areaName ) {
            if ( areaName === 'local' && COLLAPSED_KEY in changes ) {
                isCollapsed = changes[ COLLAPSED_KEY ].newValue === true;
                indicator?.setCollapsed( isCollapsed );
            }
            if ( areaName === 'local' && POSITIONS_KEY in changes ) {
                position = readPosition( changes[ POSITIONS_KEY ].newValue?.[ site ] );
                indicator?.setPosition( position );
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
        module.exports = { createTracker, getActivity, describeWarning, describeIndicator, IDLE_AFTER_MS, INDICATOR_ID, QUESTION_ID, POSITIONS_KEY };
    }
} )();
