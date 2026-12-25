// The only place edits are drawn, so the editor, the library and exported files always look the same.
const PEN_COLOR = '#ef4444';
const PEN_WIDTH = 6;
const HIGHLIGHT_COLOR = 'rgba(250, 204, 21, 0.35)';
const SOLID_COLOR = '#000000';
const BLUR_RADIUS = 28;
const MOSAIC_BLOCK_SIZE = 12;
const THUMBNAIL_WIDTH = 640;
const THUMBNAIL_HEIGHT = 400;

export const PEN = { color: PEN_COLOR, width: PEN_WIDTH };

function createCanvas( width, height ) {
    const canvas = document.createElement( 'canvas' );
    canvas.width = Math.max( 1, Math.round( width ) );
    canvas.height = Math.max( 1, Math.round( height ) );
    return canvas;
}

function fillRect( context, rect, color ) {
    context.fillStyle = color;
    context.fillRect( rect.x, rect.y, rect.width, rect.height );
}

// Blurs a wider area than asked for, so the edges of the rectangle don't fade out.
function drawBlur( context, rect ) {
    const { canvas } = context;
    const padding = BLUR_RADIUS * 3;
    const left = Math.max( 0, rect.x - padding );
    const top = Math.max( 0, rect.y - padding );
    const width = Math.min( canvas.width, rect.x + rect.width + padding ) - left;
    const height = Math.min( canvas.height, rect.y + rect.height + padding ) - top;
    const blurred = createCanvas( width, height );
    const blurredContext = blurred.getContext( '2d' );

    blurredContext.filter = `blur(${BLUR_RADIUS}px)`;
    blurredContext.drawImage( canvas, left, top, width, height, 0, 0, blurred.width, blurred.height );
    context.drawImage(
        blurred,
        rect.x - left, rect.y - top, rect.width, rect.height,
        rect.x, rect.y, rect.width, rect.height
    );
}

function drawMosaic( context, rect ) {
    const small = createCanvas( Math.ceil( rect.width / MOSAIC_BLOCK_SIZE ), Math.ceil( rect.height / MOSAIC_BLOCK_SIZE ) );
    const smallContext = small.getContext( '2d' );

    smallContext.imageSmoothingEnabled = true;
    smallContext.drawImage( context.canvas, rect.x, rect.y, rect.width, rect.height, 0, 0, small.width, small.height );
    context.imageSmoothingEnabled = false;
    context.drawImage( small, 0, 0, small.width, small.height, rect.x, rect.y, rect.width, rect.height );
    context.imageSmoothingEnabled = true;
}

function drawRectangle( context, { tool, mode, rect } ) {
    if ( tool === 'highlight' ) fillRect( context, rect, HIGHLIGHT_COLOR );
    else if ( mode === 'solid' ) fillRect( context, rect, SOLID_COLOR );
    else if ( mode === 'blur' ) drawBlur( context, rect );
    // Early redactions have no saved style and were always drawn as Mosaic.
    else drawMosaic( context, rect );
}

function drawPenStroke( context, { points, color = PEN_COLOR, width = PEN_WIDTH } ) {
    if ( !Array.isArray( points ) || points.length < 2 ) return;

    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo( points[ 0 ].x, points[ 0 ].y );
    for ( const point of points.slice( 1 ) ) context.lineTo( point.x, point.y );
    context.stroke();
}

export function drawScreenshot( context, image, edits ) {
    context.clearRect( 0, 0, context.canvas.width, context.canvas.height );
    context.drawImage( image, 0, 0 );
    for ( const edit of edits ) {
        if ( edit.kind === 'rect' ) drawRectangle( context, edit );
        else if ( edit.kind === 'pen' ) drawPenStroke( context, edit );
    }
}

export async function renderEditedCanvas( { originalBlob, edits = [] } ) {
    const image = await createImageBitmap( originalBlob );
    try {
        const canvas = createCanvas( image.width, image.height );
        drawScreenshot( canvas.getContext( '2d' ), image, edits );
        return canvas;
    } finally {
        image.close();
    }
}

export function canvasToBlob( canvas ) {
    return new Promise( ( resolve, reject ) => {
        canvas.toBlob( blob => {
            if ( blob ) resolve( blob );
            else reject( new Error( 'The image could not be created.' ) );
        }, 'image/png' );
    } );
}

// The top of the page, because a whole long page is unreadable at this size.
export function createThumbnail( canvas ) {
    const sourceHeight = Math.min( canvas.height, canvas.width * THUMBNAIL_HEIGHT / THUMBNAIL_WIDTH );
    const scale = Math.min( 1, THUMBNAIL_WIDTH / canvas.width );
    const thumbnail = createCanvas( canvas.width * scale, sourceHeight * scale );
    const context = thumbnail.getContext( '2d' );
    context.imageSmoothingQuality = 'high';
    context.drawImage( canvas, 0, 0, canvas.width, sourceHeight, 0, 0, thumbnail.width, thumbnail.height );
    return canvasToBlob( thumbnail );
}
