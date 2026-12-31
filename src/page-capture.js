// Runs in the frames of a page while it is captured. It finds what scrolls and where that is, hides the parts
// that stay still while the rest scrolls, and puts everything back.
( function( root ) {
    const MIN_SCROLLABLE_PX = 8;
    const MIN_VISIBLE_SHARE = 0.2;
    const MIN_PART_PX = 8;
    const MIN_STYLED_WIDTH_PX = 40;
    const MIN_STYLED_HEIGHT_PX = 20;
    const EDGE_PX = 16;
    const WIDE_SHARE = 0.4;
    const LARGE_SHARE = 0.5;
    // Less than a row, so a list that reuses its rows can't look as if it stood still.
    const NUDGE_PX = 7;
    const MIN_NUDGE_PX = 3;
    const STILL_PX = 0.5;
    const SCROLL_SETTLE_MS = 80;
    const SCALE_TOLERANCE_PX = 1.5;
    const FRAME_MESSAGE = 'infinity-gauntlet-frame';
    const FRAME_WAIT_MS = 500;
    const FRAME_POLL_MS = 10;
    const HIDE_SCROLLBARS = `
        * { scrollbar-width: none !important; scrollbar-gutter: auto !important; }
        *::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }
    `;

    // An extension that was reloaded during a capture could not put the page back, so the next one does.
    root.InfinityGauntletPageCapture?.restore();

    let target = null;
    const expectedTokens = new Set();
    const frames = new Map();
    const savedStyles = new Map();
    const savedScrolls = new Map();
    const addedStyles = [];
    const hiddenParts = new Set();
    const partsForEnd = new Set();
    const styledParts = new WeakSet();

    const wait = ms => new Promise( resolve => setTimeout( resolve, ms ) );
    const isRoot = element => element === document.scrollingElement;

    function getShadowRoot( element ) {
        if ( !( element instanceof HTMLElement ) ) return null;
        return root.chrome?.dom?.openOrClosedShadowRoot?.( element ) || element.shadowRoot;
    }

    function listElements( container = document, elements = [] ) {
        for ( const element of container.querySelectorAll( '*' ) ) {
            elements.push( element );
            const shadowRoot = getShadowRoot( element );
            if ( shadowRoot ) listElements( shadowRoot, elements );
        }
        return elements;
    }

    function getParent( element ) {
        if ( element.assignedSlot ) return element.assignedSlot;
        if ( element.parentElement ) return element.parentElement;
        return element.getRootNode().host || null;
    }

    function getPath( element ) {
        const path = [];
        for ( let current = element; current; current = getParent( current ) ) path.push( current );
        return path;
    }

    // Remembers the answers, because parents are shared by many elements.
    function createTreeCheck( isMatch ) {
        const answers = new Map();
        return function check( element ) {
            if ( !element ) return false;
            if ( !answers.has( element ) ) answers.set( element, isMatch( element ) || check( getParent( element ) ) );
            return answers.get( element );
        };
    }

    const intersect = ( a, b ) => ( {
        left: Math.max( a.left, b.left ),
        top: Math.max( a.top, b.top ),
        right: Math.min( a.right, b.right ),
        bottom: Math.min( a.bottom, b.bottom )
    } );
    const getWidth = box => Math.max( 0, box.right - box.left );
    const getHeight = box => Math.max( 0, box.bottom - box.top );
    const getArea = box => getWidth( box ) * getHeight( box );
    const getViewport = () => ( { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } );

    // The inside of the borders, where the content is.
    function getContentBox( element ) {
        if ( isRoot( element ) ) return getViewport();
        const rect = element.getBoundingClientRect();
        const style = element.tagName === 'IFRAME' || element.tagName === 'FRAME' ? window.getComputedStyle( element ) : null;
        const getPadding = side => parseFloat( style?.getPropertyValue( `padding-${side}` ) ) || 0;
        const left = rect.left + element.clientLeft + getPadding( 'left' );
        const top = rect.top + element.clientTop + getPadding( 'top' );
        return {
            left,
            top,
            right: rect.left + element.clientLeft + element.clientWidth - getPadding( 'right' ),
            bottom: rect.top + element.clientTop + element.clientHeight - getPadding( 'bottom' )
        };
    }

    function getVisibleBox( element ) {
        let box = intersect( getContentBox( element ), getViewport() );
        let { position } = window.getComputedStyle( element );
        for ( const parent of getPath( element ).slice( 1 ) ) {
            // Nothing around a part that is fixed to the window can cut it off.
            if ( position === 'fixed' ) break;
            if ( isRoot( parent ) || parent === document.body || parent === document.documentElement ) continue;
            const style = window.getComputedStyle( parent );
            const { overflowX, overflowY, display } = style;
            position = style.position;
            if ( display === 'contents' || display === 'inline' ) continue;
            const clip = getContentBox( parent );
            if ( overflowY !== 'visible' ) box = intersect( box, { ...box, top: clip.top, bottom: clip.bottom } );
            if ( overflowX !== 'visible' ) box = intersect( box, { ...box, left: clip.left, right: clip.right } );
        }
        return box;
    }

    // One pixel of a scaled element isn't one pixel on screen, so its pieces can't be joined.
    function isScaled( element ) {
        if ( isRoot( element ) || typeof element.offsetWidth !== 'number' ) return false;
        const rect = element.getBoundingClientRect();
        return Math.abs( rect.width - element.offsetWidth ) > SCALE_TOLERANCE_PX ||
            Math.abs( rect.height - element.offsetHeight ) > SCALE_TOLERANCE_PX;
    }

    const getOverflowY = element => element ? window.getComputedStyle( element ).overflowY : 'visible';
    const isBodyOverflowForWindow = () => getOverflowY( document.documentElement ) === 'visible';

    function isWindowLocked() {
        const overflowY = isBodyOverflowForWindow() ? getOverflowY( document.body ) : getOverflowY( document.documentElement );
        return overflowY === 'hidden' || overflowY === 'clip';
    }

    function getScrollHeight( element ) {
        return isRoot( element )
            ? Math.max( element.scrollHeight, document.body?.scrollHeight || 0, window.innerHeight )
            : element.scrollHeight;
    }

    const getScrollable = element => getScrollHeight( element ) - ( isRoot( element ) ? window.innerHeight : element.clientHeight );

    function getScore( element ) {
        const scrollable = getScrollable( element );
        if ( scrollable < MIN_SCROLLABLE_PX ) return 0;
        if ( isRoot( element ) ) return scrollable * getArea( getViewport() );
        if ( element === document.documentElement || ( element === document.body && isBodyOverflowForWindow() ) ) return 0;
        if ( ![ 'auto', 'scroll', 'overlay' ].includes( getOverflowY( element ) ) ) return 0;

        const visibleArea = getArea( getVisibleBox( element ) );
        return visibleArea < getArea( getViewport() ) * MIN_VISIBLE_SHARE ? 0 : scrollable * visibleArea;
    }

    function getBackgroundColor() {
        const colors = [ target, document.body, document.documentElement ]
            .filter( Boolean )
            .map( element => window.getComputedStyle( element ).backgroundColor );
        return colors.find( color => color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)' ) || '#ffffff';
    }

    function find() {
        const windowScroller = document.scrollingElement;
        let best = null;
        let bestScore = 0;
        for ( const element of listElements() ) {
            if ( element === windowScroller ) continue;
            const score = getScore( element );
            if ( score > bestScore ) [ best, bestScore ] = [ element, score ];
        }
        const windowScore = windowScroller ? getScore( windowScroller ) : 0;
        if ( windowScore > 0 && ( !best || ( !isWindowLocked() && windowScore >= bestScore ) ) ) best = windowScroller;

        target = best;
        return {
            hasScroller: Boolean( target ),
            title: document.title,
            backgroundColor: getBackgroundColor(),
            devicePixelRatio: window.devicePixelRatio || 1
        };
    }

    function readArea() {
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        if ( !target ) {
            return {
                viewport, box: getViewport(), contentTop: 0, contentBottom: window.innerHeight, isWindow: true, isUsable: true, y: 0, isAtEnd: true, scrollHeight: window.innerHeight
            };
        }
        const { top: contentTop, bottom: contentBottom } = getContentBox( target );
        return {
            viewport,
            box: getVisibleBox( target ),
            contentTop,
            contentBottom,
            isWindow: isRoot( target ),
            isUsable: target.isConnected && !isScaled( target ),
            y: target.scrollTop,
            isAtEnd: target.scrollTop >= target.scrollHeight - target.clientHeight - 1,
            scrollHeight: getScrollHeight( target )
        };
    }

    // Any page can send messages, so a frame counts only when the message is a real one, brings the token that was
    // made for this capture, and comes from a frame inside this page. Nothing else in the message is used.
    function handleFrameMessage( event ) {
        if ( !event.isTrusted || event.data?.type !== FRAME_MESSAGE || !expectedTokens.has( event.data.token ) ) return;
        const frame = listElements().find( element => (
            ( element.tagName === 'IFRAME' || element.tagName === 'FRAME' ) && element.contentWindow === event.source
        ) );
        if ( !frame ) return;
        expectedTokens.delete( event.data.token );
        frames.set( event.data.token, frame );
        if ( expectedTokens.size === 0 ) window.removeEventListener( 'message', handleFrameMessage, true );
    }

    function expectFrame( token ) {
        expectedTokens.add( token );
        window.addEventListener( 'message', handleFrameMessage, true );
        return {};
    }

    function announceFrame( token ) {
        window.parent.postMessage( { type: FRAME_MESSAGE, token }, '*' );
        return {};
    }

    async function readFrame( token ) {
        const giveUpAt = Date.now() + FRAME_WAIT_MS;
        while ( !frames.has( token ) && expectedTokens.has( token ) && Date.now() < giveUpAt ) await wait( FRAME_POLL_MS );

        const frame = frames.get( token );
        if ( !frame?.isConnected || isScaled( frame ) ) return { isFound: false };
        return {
            isFound: true,
            viewport: { width: window.innerWidth, height: window.innerHeight },
            box: getContentBox( frame ),
            visibleBox: getVisibleBox( frame )
        };
    }

    function setStyle( element, property, value ) {
        if ( !savedStyles.has( element ) ) savedStyles.set( element, { text: element.getAttribute( 'style' ), properties: new Map() } );
        const saved = savedStyles.get( element );
        const { properties } = saved;
        if ( !properties.has( property ) ) {
            properties.set( property, {
                value: element.style.getPropertyValue( property ),
                priority: element.style.getPropertyPriority( property )
            } );
        }
        element.style.setProperty( property, value, 'important' );
        properties.get( property ).applied = element.style.getPropertyValue( property );
        saved.appliedText = element.style.cssText;
    }

    // A value that the page changed in the meantime is left as the page wants it.
    function putPropertyBack( element, property ) {
        const saved = savedStyles.get( element );
        const { value, priority, applied } = saved.properties.get( property );
        const isUntouched = element.style.cssText === saved.appliedText;
        if ( element.style.getPropertyValue( property ) === applied && element.style.getPropertyPriority( property ) === 'important' ) {
            if ( value ) element.style.setProperty( property, value, priority );
            else element.style.removeProperty( property );
        }
        saved.properties.delete( property );
        if ( isUntouched ) saved.appliedText = element.style.cssText;
    }

    // The whole attribute goes back when only this file changed it, because a shorthand can't be rebuilt from its parts.
    function putStyleBack( element ) {
        const { text, appliedText, properties } = savedStyles.get( element );
        const isUntouched = element.style.cssText === appliedText;
        if ( !isUntouched ) for ( const property of [ ...properties.keys() ] ) putPropertyBack( element, property );
        savedStyles.delete( element );

        // Chrome writes the attribute only when it is read, and leaves an empty one behind if it is removed before that.
        const current = element.getAttribute( 'style' );
        if ( isUntouched && text !== null ) element.setAttribute( 'style', text );
        else if ( isUntouched || ( text === null && current === '' ) ) element.removeAttribute( 'style' );
    }

    function hide( element ) {
        hiddenParts.add( element );
        setStyle( element, 'visibility', 'hidden' );
        const shadowRoot = getShadowRoot( element );
        for ( const child of [ ...listElements( element ), ...( shadowRoot ? listElements( shadowRoot ) : [] ) ] ) {
            if ( child.style && window.getComputedStyle( child ).visibility === 'visible' ) setStyle( child, 'visibility', 'hidden' );
        }
    }

    function show( element ) {
        hiddenParts.delete( element );
        const isPartOfIt = createTreeCheck( candidate => candidate === element );
        for ( const [ child, { properties } ] of [ ...savedStyles ] ) {
            if ( !properties.has( 'visibility' ) || !isPartOfIt( child ) ) continue;
            if ( properties.size === 1 ) putStyleBack( child );
            else putPropertyBack( child, 'visibility' );
        }
    }

    const isWide = ( rect, area ) => getWidth( rect ) >= getWidth( area ) * WIDE_SHARE;
    const isAtTop = ( rect, area ) => rect.top <= area.top + EDGE_PX && rect.bottom > area.top + EDGE_PX;
    const isAtBottom = ( rect, area ) => area.bottom - rect.bottom <= EDGE_PX && rect.top > area.top + EDGE_PX;

    // A bar along the bottom belongs under the last content, everything else beside or above the first.
    function hidePinned( element, rect, area, isFirst ) {
        if ( isWide( rect, area ) && isAtBottom( rect, area ) ) {
            partsForEnd.add( element );
            hide( element );
        } else if ( !isFirst ) {
            hide( element );
        }
    }

    // Used for the first piece only, so a place in the window is also the place in the page.
    function placeAtStart( element, rect ) {
        const styles = {
            position: 'absolute',
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            right: 'auto',
            bottom: 'auto',
            width: `${rect.width}px`,
            height: `${rect.height}px`
        };
        for ( const [ property, value ] of Object.entries( styles ) ) setStyle( element, property, value );
    }

    function letScrollAway( element ) {
        setStyle( element, 'position', 'relative' );
        for ( const side of [ 'top', 'right', 'bottom', 'left' ] ) setStyle( element, side, 'auto' );
    }

    // Parts pinned by their style can be put where they belong, so all of a tall one is captured.
    function settleStyledParts( isFirst ) {
        const area = getVisibleBox( target );
        const isInTarget = createTreeCheck( element => element === target );
        const isHidden = createTreeCheck( element => hiddenParts.has( element ) );

        for ( const element of listElements() ) {
            const { position, display, visibility, opacity } = window.getComputedStyle( element );
            const isSticky = position === 'sticky';
            if ( !isSticky && !( position === 'fixed' && isRoot( target ) ) ) continue;
            if ( display === 'none' || visibility === 'hidden' || opacity === '0' || isHidden( element ) ) continue;
            if ( element === target || ( !isRoot( target ) && !isInTarget( element ) ) ) continue;

            const rect = element.getBoundingClientRect();
            if ( rect.width < MIN_STYLED_WIDTH_PX || rect.height < MIN_STYLED_HEIGHT_PX ) continue;

            styledParts.add( element );
            if ( isRoot( target ) && isWide( rect, area ) && isAtTop( rect, area ) ) {
                if ( !isFirst ) hide( element );
            } else if ( isSticky ) {
                letScrollAway( element );
            } else if ( isFirst && !( isWide( rect, area ) && isAtBottom( rect, area ) ) ) {
                placeAtStart( element, rect );
            } else {
                hidePinned( element, rect, area, isFirst );
            }
        }
    }

    function readTops( area ) {
        const isInTarget = createTreeCheck( element => element === target );
        const tops = new Map();
        for ( const element of listElements( isRoot( target ) ? document.body : document ) ) {
            if ( element === target || !element.style || styledParts.has( element ) ) continue;
            const rect = element.getBoundingClientRect();
            const seen = intersect( rect, area );
            if ( getWidth( seen ) < MIN_PART_PX || getHeight( seen ) < MIN_PART_PX || !isInTarget( element ) ) continue;
            tops.set( element, rect.top );
        }
        return tops;
    }

    // Finds what a script keeps in place, which its style doesn't show. A large part that stays still is usually the
    // surface that the content is drawn on, so only smaller parts of it are considered.
    function hideStillParts( topsBefore, area, isFirst ) {
        const handled = new Set();
        const isHandled = createTreeCheck( element => hiddenParts.has( element ) || handled.has( element ) );
        for ( const [ element, top ] of topsBefore ) {
            const rect = element.getBoundingClientRect();
            if ( Math.abs( rect.top - top ) > STILL_PX || isHandled( element ) ) continue;
            if ( getArea( intersect( rect, area ) ) > getArea( area ) * LARGE_SHARE ) continue;
            handled.add( element );
            hidePinned( element, rect, area, isFirst );
        }
    }

    // Two elements can only be compared where both, or what holds them, are in the same document or shadow root.
    function findCommonScope( element, covered ) {
        const coveredPath = getPath( covered );
        for ( const part of getPath( element ) ) {
            const scope = part.getRootNode();
            const coveredPart = coveredPath.find( candidate => candidate.getRootNode() === scope );
            if ( coveredPart ) return { scope, part, coveredPart };
        }
        return null;
    }

    function isDrawnOver( element, covered, x, y ) {
        // The browser leaves these out when it is asked what is at a point.
        if ( window.getComputedStyle( element ).pointerEvents === 'none' ) return true;
        const common = findCommonScope( element, covered );
        if ( !common ) return false;
        const isPartOfElement = createTreeCheck( part => part === common.part );
        const isPartOfCovered = createTreeCheck( part => part === common.coveredPart );
        const top = common.scope.elementsFromPoint( x, y ).find( part => isPartOfElement( part ) || isPartOfCovered( part ) );
        return isPartOfElement( top );
    }

    // Finds what lies over the scrolling area but isn't in it, such as a chat button. It would be in every piece.
    function hideCovering( { token, isFirst } ) {
        const covered = token ? frames.get( token ) : target;
        if ( !covered || isRoot( covered ) ) return {};

        const area = getVisibleBox( covered );
        const path = new Set( getPath( covered ) );
        const isInCovered = createTreeCheck( element => element === covered );
        const isHidden = createTreeCheck( element => hiddenParts.has( element ) );
        const isFloating = createTreeCheck( element => !path.has( element ) && window.getComputedStyle( element ).position !== 'static' );

        for ( const element of listElements() ) {
            if ( path.has( element ) || !element.style || isInCovered( element ) ) continue;
            const rect = element.getBoundingClientRect();
            const overlap = intersect( rect, area );
            if ( getWidth( overlap ) < MIN_PART_PX || getHeight( overlap ) < MIN_PART_PX ) continue;
            if ( getArea( overlap ) > getArea( area ) * LARGE_SHARE || !isFloating( element ) || isHidden( element ) ) continue;
            const x = ( overlap.left + overlap.right ) / 2;
            const y = ( overlap.top + overlap.bottom ) / 2;
            if ( isDrawnOver( element, covered, x, y ) ) hidePinned( element, rect, area, isFirst );
        }
        return {};
    }

    function saveScroll( element ) {
        if ( !savedScrolls.has( element ) ) savedScrolls.set( element, { left: element.scrollLeft, top: element.scrollTop } );
    }

    // "instant" wins over a page that asks for smooth scrolling.
    function scrollTo( element, { left, top } ) {
        ( isRoot( element ) ? window : element ).scrollTo( { left, top, behavior: 'instant' } );
    }

    // What the window cuts off could never be captured, so the area is moved into view where the page allows it.
    // Moving something in a frame can also scroll the page around that frame, so the positions are saved in any case.
    function reveal( { token } = {} ) {
        const element = token ? frames.get( token ) : target;
        if ( !element ) return {};
        for ( const parent of getPath( element ).slice( 1 ) ) saveScroll( parent );
        const height = getHeight( getContentBox( element ) );
        if ( isRoot( element ) || height - getHeight( getVisibleBox( element ) ) < MIN_SCROLLABLE_PX ) return {};
        element.scrollIntoView( { block: height > window.innerHeight ? 'start' : 'nearest', inline: 'nearest', behavior: 'instant' } );
        return {};
    }

    function prepare() {
        if ( !target ) return {};
        saveScroll( target );
        for ( const place of new Set( [ document.documentElement, target.getRootNode() ] ) ) {
            if ( place === document ) continue;
            const style = document.createElement( 'style' );
            style.textContent = HIDE_SCROLLBARS;
            place.append( style );
            addedStyles.push( style );
        }
        setStyle( target, 'scroll-snap-type', 'none' );
        return {};
    }

    async function showPart( { y, isFirst } ) {
        if ( !target ) return {};
        const nudgedY = y >= NUDGE_PX ? y - NUDGE_PX : y + NUDGE_PX;
        scrollTo( target, { left: 0, top: nudgedY } );
        await wait( SCROLL_SETTLE_MS );
        settleStyledParts( isFirst );
        const area = getVisibleBox( target );
        const startY = target.scrollTop;
        const topsBefore = readTops( area );
        scrollTo( target, { left: 0, top: y } );
        await wait( SCROLL_SETTLE_MS );
        if ( Math.abs( target.scrollTop - startY ) >= MIN_NUDGE_PX ) hideStillParts( topsBefore, area, isFirst );
        return {};
    }

    function showEnd() {
        const heights = [ ...partsForEnd ].map( element => element.getBoundingClientRect().height );
        for ( const element of partsForEnd ) show( element );
        partsForEnd.clear();
        return { height: Math.max( 0, ...heights ) };
    }

    // A bar across the window under the area, such as a status bar, belongs under the last content.
    function findBarBelow( { left, right, bottom } ) {
        const y = bottom + ( window.innerHeight - bottom ) / 2;
        const isBar = element => {
            const rect = element.getBoundingClientRect();
            return rect.top >= bottom - 1 && rect.left < left && rect.right >= right - 1;
        };
        const isFound = window.innerHeight - bottom >= 1 && left >= 1 &&
            document.elementsFromPoint( ( left + right ) / 2, y ).some( isBar );
        return { isFound };
    }

    function restore() {
        for ( const element of [ ...savedStyles.keys() ] ) putStyleBack( element );
        for ( const style of addedStyles ) style.remove();
        for ( const [ element, position ] of savedScrolls ) {
            if ( element.scrollTop !== position.top || element.scrollLeft !== position.left ) scrollTo( element, position );
        }
        window.removeEventListener( 'message', handleFrameMessage, true );
        for ( const list of [ expectedTokens, frames, savedStyles, savedScrolls, hiddenParts, partsForEnd ] ) list.clear();
        addedStyles.length = 0;
        target = null;
        return {};
    }

    const api = {
        find,
        readArea,
        expectFrame,
        announceFrame,
        readFrame,
        reveal,
        prepare,
        showPart,
        hideCovering,
        showEnd,
        findBarBelow,
        restore
    };

    root.InfinityGauntletPageCapture = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
