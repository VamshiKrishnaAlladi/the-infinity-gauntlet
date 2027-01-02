( function ( root, factory ) {
    const settings = root.InfinityGauntletYouTube ||
        ( typeof require !== 'undefined' ? require( './youtube-settings' ) : null );
    const api = factory( settings );

    root.InfinityGauntletMiniPlayerLayout = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : this, function ( { MINI_PLAYER_LAYOUT_KEY, MINI_PLAYER_SIZE } ) {
    // Where the open mini player was put, so a later change can be told apart from our own placing.
    const PLACED_KEY = 'miniPlayerPlaced';
    // The browser's title bar is never this tall; a larger frame from a page is not believed.
    const MAX_FRAME = 200;
    // Chrome keeps a new picture-in-picture window off the screen's corner by 2% of the room left around it.
    const CORNER_GAP_SHARE = 0.02;
    let isPlacing = false;

    const getBounds = ( { left, top, width, height } ) => ( { left, top, width, height } );
    const isSameSize = ( a, b ) => a.width === b.width && a.height === b.height;
    const isSamePosition = ( a, b ) => a.left === b.left && a.top === b.top;

    function fitInside( bounds, area ) {
        const width = Math.min( bounds.width, area.width );
        const height = Math.min( bounds.height, area.height );
        return {
            left: Math.max( area.left, Math.min( bounds.left, area.left + area.width - width ) ),
            top: Math.max( area.top, Math.min( bounds.top, area.top + area.height - height ) ),
            width,
            height
        };
    }

    function hasCentreInside( { left, top, width, height }, area ) {
        const x = left + width / 2;
        const y = top + height / 2;
        return x >= area.left && x < area.left + area.width && y >= area.top && y < area.top + area.height;
    }

    async function moveWindow( id, bounds ) {
        await chrome.windows.update( id, bounds );
        // Above a quarter of the screen the browser shrinks the window and ignores the position that came with the size.
        const actual = await chrome.windows.get( id );
        if ( !isSamePosition( actual, bounds ) ) await chrome.windows.update( id, { left: bounds.left, top: bounds.top } );
    }

    async function applyLayout( id, layout, mainScreen ) {
        if ( !hasCentreInside( layout, mainScreen ) ) {
            try {
                await moveWindow( id, layout );
                return;
            } catch {
                // The browser refuses a place that is mostly off every screen, such as one on a display that is gone.
            }
        }
        await moveWindow( id, fitInside( layout, mainScreen ) );
    }

    function getDefaultBounds( frame, area ) {
        const width = MINI_PLAYER_SIZE.width + frame.width;
        const height = MINI_PLAYER_SIZE.height + frame.height;
        const roomRight = area.left + area.width - width;
        const roomBelow = area.top + area.height - height;
        const gap = Math.floor( ( roomRight + roomBelow ) / 2 * CORNER_GAP_SHARE );
        return fitInside( { left: roomRight - gap, top: roomBelow - gap, width, height }, area );
    }

    function readFrameSide( value ) {
        return Number.isInteger( value ) && value >= 0 && value <= MAX_FRAME ? value : 0;
    }

    // The browser allows one picture-in-picture window at a time, and only that one is always on top.
    async function findMiniPlayer() {
        return ( await chrome.windows.getAll() ).find( ( { alwaysOnTop } ) => alwaysOnTop );
    }

    // Whatever moves the window meanwhile is our own placing, so it is neither saved nor mistaken for the user's.
    async function placeWithoutSaving( place, { isForgetting = false } = {} ) {
        isPlacing = true;
        try {
            if ( isForgetting ) await chrome.storage.local.remove( MINI_PLAYER_LAYOUT_KEY );
            const miniPlayer = await findMiniPlayer();
            if ( !miniPlayer ) return;
            await place( miniPlayer );
            const placed = { id: miniPlayer.id, ...getBounds( await chrome.windows.get( miniPlayer.id ) ) };
            await chrome.storage.session.set( { [ PLACED_KEY ]: placed } );
        } finally {
            isPlacing = false;
        }
    }

    function placeMiniPlayer( readMainScreen ) {
        return placeWithoutSaving( async miniPlayer => {
            const { [ MINI_PLAYER_LAYOUT_KEY ]: layout } = await chrome.storage.local.get( [ MINI_PLAYER_LAYOUT_KEY ] );
            const isInPlace = layout && isSameSize( layout, miniPlayer ) && isSamePosition( layout, miniPlayer );
            if ( layout && !isInPlace ) await applyLayout( miniPlayer.id, layout, await readMainScreen() );
        } );
    }

    // The frame is the browser's bar around the picture, which only the page can measure.
    function resetMiniPlayer( frame, readMainScreen ) {
        const measured = { width: readFrameSide( frame?.width ), height: readFrameSide( frame?.height ) };
        return placeWithoutSaving( async miniPlayer => {
            await moveWindow( miniPlayer.id, getDefaultBounds( measured, await readMainScreen() ) );
        }, { isForgetting: true } );
    }

    // The size and the position are kept apart, so moving a player that had to be shrunk to fit keeps the larger size.
    async function handleBoundsChanged( changedWindow ) {
        if ( isPlacing || !changedWindow.alwaysOnTop ) return;
        const bounds = getBounds( changedWindow );
        const { [ PLACED_KEY ]: placed } = await chrome.storage.session.get( [ PLACED_KEY ] );
        if ( placed?.id !== changedWindow.id ) return;
        const isResized = !isSameSize( bounds, placed );
        const isMoved = !isSamePosition( bounds, placed );
        if ( !isResized && !isMoved ) return;

        const { [ MINI_PLAYER_LAYOUT_KEY ]: saved = bounds } = await chrome.storage.local.get( [ MINI_PLAYER_LAYOUT_KEY ] );
        const { left, top } = isMoved ? bounds : saved;
        const { width, height } = isResized ? bounds : saved;
        await chrome.storage.local.set( { [ MINI_PLAYER_LAYOUT_KEY ]: { left, top, width, height } } );
    }

    return { fitInside, placeMiniPlayer, resetMiniPlayer, handleBoundsChanged };
} );
