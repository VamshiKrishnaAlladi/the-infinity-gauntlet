// Works with src/page-capture.js in every frame of a page: picks what to scroll, and works out where that is on
// screen from the place of each frame that holds it.
( function( root ) {
    const PAGE_FILE = 'src/page-capture.js';
    const FRAME_LIMIT_MS = 3000;
    const RESTORE_LIMIT_MS = 1000;
    const MIN_VISIBLE_SHARE = 0.2;
    const SIZE_TOLERANCE_PX = 1.5;

    const getWidth = box => Math.max( 0, box.right - box.left );
    const getHeight = box => Math.max( 0, box.bottom - box.top );
    const getArea = box => getWidth( box ) * getHeight( box );

    // Both run in the page.
    function callPageCapture( name, args ) {
        return globalThis.InfinityGauntletPageCapture[ name ]( ...args );
    }

    function restoreCapturedPage() {
        return globalThis.InfinityGauntletPageCapture?.restore() || {};
    }

    async function withLimit( answer, limitMs ) {
        let timer;
        const limit = new Promise( ( resolve, reject ) => {
            timer = setTimeout( () => reject( new Error( 'A frame of the page did not answer' ) ), limitMs );
        } );
        try {
            return await Promise.race( [ answer, limit ] );
        } finally {
            clearTimeout( timer );
        }
    }

    async function run( tabId, frameId, script ) {
        const [ injection ] = await chrome.scripting.executeScript( { target: { tabId, frameIds: [ frameId ] }, ...script } );
        return injection?.result;
    }

    // The browser reports an error in the page as an empty answer.
    async function call( tabId, frameId, name, ...args ) {
        const answer = await run( tabId, frameId, { func: callPageCapture, args: [ name, args ] } );
        if ( !answer ) throw new Error( `The page could not be prepared for the capture (${name})` );
        return answer;
    }

    async function listFrames( tabId ) {
        const frames = await chrome.webNavigation.getAllFrames( { tabId } ) || [];
        const children = frames.filter( ( { frameId } ) => frameId !== 0 );
        return [ { frameId: 0 }, ...children.map( ( { frameId, parentFrameId } ) => ( { frameId, parentFrameId } ) ) ];
    }

    async function searchFrame( tabId, frame ) {
        await run( tabId, frame.frameId, { files: [ PAGE_FILE ] } );
        return { ...frame, ...await call( tabId, frame.frameId, 'find' ) };
    }

    async function searchChildFrame( tabId, frame ) {
        try {
            return await withLimit( searchFrame( tabId, frame ), FRAME_LIMIT_MS );
        } catch ( error ) {
            console.debug( `Capture: Skipped frame ${frame.frameId}:`, error.message );
            return null;
        }
    }

    async function searchFrames( tabId ) {
        const [ top, ...children ] = await listFrames( tabId );
        const found = await Promise.all( [
            searchFrame( tabId, top ),
            ...children.map( frame => searchChildFrame( tabId, frame ) )
        ] );
        return new Map( found.filter( Boolean ).map( frame => [ frame.frameId, frame ] ) );
    }

    // The frames around a frame, from the inside out. Null when one of them can't be reached.
    function getHolders( frames, frameId ) {
        const holders = [];
        for ( let frame = frames.get( frameId ); frame.frameId !== 0; frame = frames.get( frame.parentFrameId ) ) {
            if ( !frames.has( frame.parentFrameId ) ) return null;
            holders.push( { frameId: frame.parentFrameId, childId: frame.frameId, token: frame.token } );
        }
        return holders;
    }

    // A frame can't ask where it is, so it sends its parent a token that only this capture knows.
    async function introduceFrame( tabId, { frameId, childId, token } ) {
        try {
            await withLimit( call( tabId, frameId, 'expectFrame', token ), FRAME_LIMIT_MS );
            await withLimit( call( tabId, childId, 'announceFrame', token ), FRAME_LIMIT_MS );
        } catch ( error ) {
            console.debug( `Capture: Could not place frame ${childId}:`, error.message );
        }
    }

    async function introduceFrames( tabId, frames, candidates ) {
        const holders = candidates.flatMap( ( { frameId } ) => getHolders( frames, frameId ) || [] );
        const unique = new Map( holders.map( holder => [ holder.childId, holder ] ) );
        await Promise.all( [ ...unique.values() ].map( holder => introduceFrame( tabId, holder ) ) );
    }

    const isSameSize = ( box, { width, height } ) => (
        Math.abs( getWidth( box ) - width ) <= SIZE_TOLERANCE_PX && Math.abs( getHeight( box ) - height ) <= SIZE_TOLERANCE_PX
    );

    // Null when the place on screen isn't certain, for example because a frame is scaled.
    function placeOnScreen( area, holders ) {
        if ( !area.isUsable ) return null;

        let { box, contentTop, contentBottom, viewport } = area;
        for ( const holder of holders ) {
            if ( !holder.isFound || !isSameSize( holder.box, viewport ) ) return null;
            const { left, top } = holder.box;
            const { visibleBox } = holder;
            contentTop += top;
            contentBottom += top;
            box = {
                left: Math.max( box.left + left, visibleBox.left ),
                top: Math.max( box.top + top, visibleBox.top ),
                right: Math.min( box.right + left, visibleBox.right ),
                bottom: Math.min( box.bottom + top, visibleBox.bottom )
            };
            viewport = holder.viewport;
        }
        return {
            ...area,
            box,
            viewport,
            hiddenTop: box.top - contentTop,
            hiddenBottom: contentBottom - box.bottom,
            isWindow: area.isWindow && holders.length === 0
        };
    }

    async function readPlace( { tabId, frameId, holders } ) {
        const [ area, ...found ] = await Promise.all( [
            call( tabId, frameId, 'readArea' ),
            ...holders.map( holder => call( tabId, holder.frameId, 'readFrame', holder.token ) )
        ] );
        return placeOnScreen( area, found );
    }

    function getScore( { box, scrollHeight } ) {
        return Math.max( 0, scrollHeight - getHeight( box ) ) * getArea( box );
    }

    async function rateCandidate( tabId, frames, { frameId } ) {
        const holders = getHolders( frames, frameId );
        const own = await withLimit( call( tabId, frameId, 'readArea' ), FRAME_LIMIT_MS );
        const place = holders && await withLimit( readPlace( { tabId, frameId, holders } ), FRAME_LIMIT_MS );
        return { frameId, holders, place, box: ( place || own ).box, score: getScore( place || own ) };
    }

    async function rateCandidates( tabId, frames, candidates ) {
        const rated = await Promise.all( candidates.map( candidate => (
            rateCandidate( tabId, frames, candidate ).catch( error => {
                if ( candidate.frameId === 0 ) throw error;
                console.debug( `Capture: Skipped frame ${candidate.frameId}:`, error.message );
                return null;
            } )
        ) ) );
        return rated.filter( Boolean );
    }

    // Finds what to capture. "area" is null when nothing on the page can be captured with certainty.
    async function open( tabId ) {
        const frames = await searchFrames( tabId );
        for ( const frame of frames.values() ) frame.token = crypto.randomUUID();
        const candidates = [ ...frames.values() ].filter( ( { hasScroller } ) => hasScroller );
        await introduceFrames( tabId, frames, candidates );

        const { viewport } = await call( tabId, 0, 'readArea' );
        const minArea = viewport.width * viewport.height * MIN_VISIBLE_SHARE;
        const rated = ( await rateCandidates( tabId, frames, candidates ) )
            .filter( ( { frameId, box } ) => frameId === 0 || getArea( box ) >= minArea )
            .sort( ( a, b ) => b.score - a.score || a.frameId - b.frameId );

        const best = rated.find( ( { place } ) => place );
        const isPlaceUnknown = rated.length > 0 && !rated[ 0 ].place;
        const frameId = best?.frameId ?? 0;
        const holders = best?.holders ?? [];
        const { title, backgroundColor } = frames.get( frameId );
        return {
            tabId,
            frameId,
            holders,
            title,
            backgroundColor,
            devicePixelRatio: frames.get( 0 ).devicePixelRatio,
            frameIds: [ ...frames.keys() ],
            hasScroller: Boolean( best ),
            isPlaceUnknown,
            area: best?.place ?? ( isPlaceUnknown ? null : await readPlace( { tabId, frameId, holders } ) )
        };
    }

    const prepare = ( { tabId, frameId } ) => call( tabId, frameId, 'prepare' );

    // From the outside in, because each frame can only be seen through the one around it.
    async function reveal( { tabId, frameId, holders } ) {
        for ( const holder of [ ...holders ].reverse() ) await call( tabId, holder.frameId, 'reveal', { token: holder.token } );
        await call( tabId, frameId, 'reveal', {} );
        return true;
    }

    async function showPart( { tabId, frameId, holders }, { y, isFirst } ) {
        await call( tabId, frameId, 'showPart', { y, isFirst } );
        await Promise.all( [
            call( tabId, frameId, 'hideCovering', { isFirst } ),
            ...holders.map( holder => call( tabId, holder.frameId, 'hideCovering', { token: holder.token, isFirst } ) )
        ] );
    }

    // Shows the bars that belong at the end, and tells how much of the last piece they cover.
    async function showEnd( { tabId, frameId, holders } ) {
        const shown = await Promise.all( [ frameId, ...holders.map( holder => holder.frameId ) ].map( id => call( tabId, id, 'showEnd' ) ) );
        return Math.max( ...shown.map( ( { height } ) => height ) );
    }

    async function hasBarBelow( { tabId }, box ) {
        return ( await call( tabId, 0, 'findBarBelow', box ) ).isFound;
    }

    async function restore( tabId, frameIds ) {
        const results = await Promise.allSettled( frameIds.map( frameId => (
            withLimit( run( tabId, frameId, { func: restoreCapturedPage } ), RESTORE_LIMIT_MS )
        ) ) );
        const failed = results.filter( ( { status } ) => status === 'rejected' );
        if ( failed.length > 0 ) console.warn( 'Capture: Could not put part of the page back:', failed[ 0 ].reason );
    }

    const api = {
        callPageCapture,
        restoreCapturedPage,
        placeOnScreen,
        open,
        readPlace,
        prepare,
        reveal,
        showPart,
        showEnd,
        hasBarBelow,
        restore
    };

    root.InfinityGauntletCaptureFrames = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
