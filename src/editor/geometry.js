export const MIN_SIZE = 2;

export function getRectBetween( start, end ) {
    return {
        x: Math.min( start.x, end.x ),
        y: Math.min( start.y, end.y ),
        width: Math.abs( end.x - start.x ),
        height: Math.abs( end.y - start.y )
    };
}

export function isLargeEnough( rect ) {
    return rect.width >= MIN_SIZE && rect.height >= MIN_SIZE;
}

function clamp( value, max ) {
    return Math.max( 0, Math.min( value, max ) );
}

// Stops at the edge without changing size, so moving a redaction can never make it cover less.
export function moveRect( rect, start, point, bounds ) {
    return {
        ...rect,
        x: clamp( rect.x + point.x - start.x, Math.max( 0, bounds.width - rect.width ) ),
        y: clamp( rect.y + point.y - start.y, Math.max( 0, bounds.height - rect.height ) )
    };
}

// The handle is named after the sides it moves: "nw", "n", "ne", "e", "se", "s", "sw" or "w".
export function resizeRect( rect, start, point, handle, bounds ) {
    const deltaX = point.x - start.x;
    const deltaY = point.y - start.y;
    const left = rect.x + ( handle.includes( 'w' ) ? deltaX : 0 );
    const top = rect.y + ( handle.includes( 'n' ) ? deltaY : 0 );
    const right = rect.x + rect.width + ( handle.includes( 'e' ) ? deltaX : 0 );
    const bottom = rect.y + rect.height + ( handle.includes( 's' ) ? deltaY : 0 );
    return getRectBetween(
        { x: clamp( left, bounds.width ), y: clamp( top, bounds.height ) },
        { x: clamp( right, bounds.width ), y: clamp( bottom, bounds.height ) }
    );
}

// Moves only the right and bottom sides, and never turns the box inside out.
export function growRect( rect, { x, y }, bounds ) {
    const grow = ( start, length, change, max ) => Math.max( MIN_SIZE, Math.min( length + change, max - start ) );
    return {
        ...rect,
        width: grow( rect.x, rect.width, x, bounds.width ),
        height: grow( rect.y, rect.height, y, bounds.height )
    };
}

// On a side shorter than minSide only the corners are offered, so the handles don't run into each other.
export function getResizeHandles( { x, y, width, height }, minSide = 0 ) {
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    const right = x + width;
    const bottom = y + height;
    return [
        { name: 'nw', x, y }, { name: 'ne', x: right, y }, { name: 'se', x: right, y: bottom }, { name: 'sw', x, y: bottom },
        ...( width < minSide ? [] : [ { name: 'n', x: centerX, y }, { name: 's', x: centerX, y: bottom } ] ),
        ...( height < minSide ? [] : [ { name: 'e', x: right, y: centerY }, { name: 'w', x, y: centerY } ] )
    ];
}

export function getHandleAt( point, rect, { tolerance, minSide } ) {
    return getResizeHandles( rect, minSide ).find( handle => (
        Math.abs( point.x - handle.x ) <= tolerance && Math.abs( point.y - handle.y ) <= tolerance
    ) )?.name || null;
}

export function containsPoint( rect, point ) {
    return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}
