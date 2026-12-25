import { PEN, drawScreenshot } from '../tools/screenshots/drawing.js';
import { createBox } from './edits.js';
import { getHandleAt, getRectBetween, getResizeHandles, isLargeEnough, moveRect, resizeRect } from './geometry.js';

const SELECTION_COLOR = '#1f5fd6';
const HIGHLIGHT_OUTLINE_COLOR = '#facc15';
const OUTLINE_WIDTH = 2;
const HANDLE_SIZE = 10;
const HANDLE_REACH = 10;
const MIN_SIDE_FOR_MIDDLE_HANDLES = 40;
const SELECTION_GAP = 3;
const MIN_SHOWN_WIDTH = 320;
const NEW_BOX = { width: 160, height: 60 };
// Leaves room for the style and remove buttons under the box.
const REVEAL_MARGIN = 64;

function getContentWidth( element ) {
    const { paddingLeft, paddingRight } = window.getComputedStyle( element );
    return element.clientWidth - ( parseFloat( paddingLeft ) || 0 ) - ( parseFloat( paddingRight ) || 0 );
}

// Two canvases: a hidden one at full size, which is what gets copied and exported, and the one on screen.
export function createEditorCanvas( { stage, image, edits, getTool, getRedactionStyle, onDragChange } ) {
    const full = document.createElement( 'canvas' );
    full.width = image.width;
    full.height = image.height;
    const fullContext = full.getContext( '2d' );
    const shown = document.createElement( 'canvas' );
    shown.className = 'picture';
    shown.tabIndex = 0;
    // Without this role, screen readers keep the arrow keys for themselves.
    shown.setAttribute( 'role', 'application' );
    shown.setAttribute( 'aria-label', 'Picture' );
    const shownContext = shown.getContext( '2d' );
    let drag = null;

    const getScale = () => shown.width / full.width;
    // How long a length on screen, in CSS pixels, is in the picture itself.
    const toPicture = length => length * window.devicePixelRatio / getScale();

    // Drawn just outside the edit, so the outline never hides part of it.
    function getSelectionRect( { x, y, width, height } ) {
        const gap = toPicture( SELECTION_GAP );
        return { x: x - gap, y: y - gap, width: width + gap * 2, height: height + gap * 2 };
    }

    function toScreen( rect ) {
        const scale = getScale();
        return [ rect.x * scale, rect.y * scale, rect.width * scale, rect.height * scale ];
    }

    function drawOutline( rect, color, dash = [] ) {
        shownContext.setLineDash( dash );
        shownContext.lineWidth = OUTLINE_WIDTH * window.devicePixelRatio;
        shownContext.strokeStyle = color;
        shownContext.strokeRect( ...toScreen( rect ) );
    }

    function drawHandles( rect ) {
        const size = HANDLE_SIZE * window.devicePixelRatio;
        const scale = getScale();
        shownContext.fillStyle = '#ffffff';
        for ( const { x, y } of getResizeHandles( rect, toPicture( MIN_SIDE_FOR_MIDDLE_HANDLES ) ) ) {
            const box = [ x * scale - size / 2, y * scale - size / 2, size, size ];
            shownContext.fillRect( ...box );
            shownContext.strokeRect( ...box );
        }
    }

    function drawStroke( points ) {
        const scale = getScale();
        shownContext.setLineDash( [] );
        shownContext.strokeStyle = PEN.color;
        shownContext.lineWidth = PEN.width * scale;
        shownContext.lineCap = 'round';
        shownContext.lineJoin = 'round';
        shownContext.beginPath();
        shownContext.moveTo( points[ 0 ].x * scale, points[ 0 ].y * scale );
        for ( const point of points.slice( 1 ) ) shownContext.lineTo( point.x * scale, point.y * scale );
        shownContext.stroke();
    }

    function drawDragPreview() {
        if ( drag?.kind === 'pen' ) {
            drawStroke( drag.points );
        } else if ( drag?.kind === 'box' && isLargeEnough( drag.rect ) ) {
            const color = getTool() === 'highlight' ? HIGHLIGHT_OUTLINE_COLOR : SELECTION_COLOR;
            drawOutline( drag.rect, color, [ 8, 5 ].map( length => length * window.devicePixelRatio ) );
        }
    }

    function show() {
        shownContext.imageSmoothingQuality = 'high';
        shownContext.clearRect( 0, 0, shown.width, shown.height );
        shownContext.drawImage( full, 0, 0, shown.width, shown.height );
        const selected = edits.getSelected();
        if ( selected ) {
            const rect = getSelectionRect( selected.rect );
            drawOutline( rect, SELECTION_COLOR );
            if ( getTool() === 'select' ) drawHandles( rect );
        }
        drawDragPreview();
    }

    // Setting the size also clears the canvas, so this always draws it again.
    function fit() {
        const pixelRatio = window.devicePixelRatio;
        const available = Math.max( 1, getContentWidth( stage ) );
        const width = Math.min( available, Math.max( MIN_SHOWN_WIDTH, full.width / pixelRatio ) );
        const height = Math.round( full.height * width / full.width );
        shown.style.width = `${width}px`;
        shown.style.height = `${height}px`;
        shown.width = Math.round( width * pixelRatio );
        shown.height = Math.round( height * pixelRatio );
        show();
    }

    function draw() {
        drawScreenshot( fullContext, image, edits.getAll() );
        show();
    }

    function getPoint( event ) {
        const box = shown.getBoundingClientRect();
        const limit = ( value, max ) => Math.max( 0, Math.min( value, max ) );
        return {
            x: limit( ( event.clientX - box.left ) * full.width / box.width, full.width ),
            y: limit( ( event.clientY - box.top ) * full.height / box.height, full.height )
        };
    }

    function startSelecting( point ) {
        const selected = edits.getSelected();
        const handle = selected && getHandleAt( point, getSelectionRect( selected.rect ), {
            tolerance: toPicture( HANDLE_REACH ), minSide: toPicture( MIN_SIDE_FOR_MIDDLE_HANDLES )
        } );
        const edit = handle ? selected : edits.findAt( point );
        edits.select( edit?.id || null );
        return edit && { kind: 'change', id: edit.id, handle, start: point, rect: { ...edit.rect }, hasMoved: false };
    }

    function changeEdit( point ) {
        if ( !drag.hasMoved ) {
            edits.startChange();
            drag.hasMoved = true;
        }
        const rect = drag.handle
            ? resizeRect( drag.rect, drag.start, point, drag.handle, full )
            : moveRect( drag.rect, drag.start, point, full );
        edits.setRect( drag.id, rect );
    }

    function handleDown( event ) {
        // Right-click and Ctrl+click on a Mac select an edit instead of starting a stroke.
        if ( event.button !== 0 || event.ctrlKey ) return;
        shown.setPointerCapture?.( event.pointerId );
        const point = getPoint( event );

        // Drawing tools never move existing edits, so a stroke can't uncover something that was hidden.
        if ( getTool() === 'select' ) {
            drag = startSelecting( point );
        } else {
            edits.select( null );
            drag = getTool() === 'pen'
                ? { kind: 'pen', points: [ point ] }
                : { kind: 'box', start: point, rect: getRectBetween( point, point ) };
        }
        onDragChange( Boolean( drag ) );
    }

    function handleMove( event ) {
        if ( !drag ) return;
        const point = getPoint( event );
        if ( drag.kind === 'change' ) {
            changeEdit( point );
            return;
        }
        if ( drag.kind === 'pen' ) drag.points.push( point );
        else drag.rect = getRectBetween( drag.start, point );
        show();
    }

    function finish( { kind, points, rect } ) {
        if ( kind === 'pen' && points.length > 1 ) {
            edits.add( { kind: 'pen', ...PEN, points } );
        } else if ( kind === 'box' && isLargeEnough( rect ) ) {
            edits.add( createBox( getTool(), getRedactionStyle(), rect ) );
        } else {
            show();
        }
    }

    function handleUp() {
        if ( !drag ) return;
        const finished = drag;
        drag = null;
        finish( finished );
        onDragChange( false );
    }

    function handleContextMenu( event ) {
        const edit = edits.findAt( getPoint( event ) );
        if ( !edit ) return;
        event.preventDefault();
        edits.select( edit.id );
    }

    shown.addEventListener( 'pointerdown', handleDown );
    shown.addEventListener( 'pointermove', handleMove );
    shown.addEventListener( 'pointerup', handleUp );
    shown.addEventListener( 'pointercancel', handleUp );
    shown.addEventListener( 'contextmenu', handleContextMenu );

    // Where an edit is on screen, in CSS pixels from the top left of the picture.
    function getShownRect( { x, y, width, height } ) {
        const scale = getScale() / window.devicePixelRatio;
        return { left: x * scale, top: y * scale, right: ( x + width ) * scale, bottom: ( y + height ) * scale };
    }

    // For a box added from the keyboard: the middle of the part of the picture that is on screen.
    function getNewBoxRect() {
        const box = shown.getBoundingClientRect();
        const view = stage.getBoundingClientRect();
        const place = ( start, end, viewStart, viewEnd, length, max ) => {
            const middle = ( Math.max( start, viewStart ) + Math.min( end, viewEnd ) ) / 2 - start;
            const size = Math.min( toPicture( length ), max );
            return [ Math.max( 0, Math.min( toPicture( middle ) - size / 2, max - size ) ), size ];
        };
        const [ x, width ] = place( box.left, box.right, view.left, view.right, NEW_BOX.width, full.width );
        const [ y, height ] = place( box.top, box.bottom, view.top, view.bottom, NEW_BOX.height, full.height );
        return { x, y, width, height };
    }

    function reveal( rect ) {
        const box = shown.getBoundingClientRect();
        const view = stage.getBoundingClientRect();
        const { left, top, right, bottom } = getShownRect( rect );
        const getScroll = ( start, end, viewStart, viewEnd ) => {
            const before = start - REVEAL_MARGIN - viewStart;
            const after = end + REVEAL_MARGIN - viewEnd;
            if ( before < 0 ) return before;
            return after > 0 ? Math.min( after, before ) : 0;
        };
        stage.scrollLeft += getScroll( box.left + left, box.left + right, view.left, view.right );
        stage.scrollTop += getScroll( box.top + top, box.top + bottom, view.top, view.bottom );
    }

    return { element: shown, full, draw, fit, show, toPicture, getShownRect, getNewBoxRect, reveal };
}
