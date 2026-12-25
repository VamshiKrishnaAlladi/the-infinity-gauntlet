const { installCanvas } = require( '../helpers/canvas' );
const { canvasToBlob, createThumbnail, renderEditedCanvas } = require( '../../src/tools/screenshots/drawing' );

const RECT = { x: 200, y: 300, width: 120, height: 24 };

describe( 'Screenshot drawing', () => {
    let canvas;

    beforeEach( () => { canvas = installCanvas(); } );
    afterEach( () => { jest.restoreAllMocks(); } );

    const render = edits => renderEditedCanvas( { originalBlob: new Blob( [ 'x' ] ), edits } );

    it( 'should draw the original at full size and free it afterwards', async () => {
        const result = await render( [] );
        expect( [ result.width, result.height ] ).toEqual( [ 1000, 3000 ] );
        expect( canvas.called( 'drawImage' ) ).toHaveLength( 1 );
        expect( canvas.image.close ).toHaveBeenCalled();
    } );

    it.each( [
        [ 'solid redaction', { tool: 'redact', mode: 'solid' }, '#000000' ],
        [ 'highlight', { tool: 'highlight', mode: null }, 'rgba(250, 204, 21, 0.35)' ]
    ] )( 'should fill a %s', async ( name, edit, color ) => {
        await render( [ { kind: 'rect', rect: RECT, ...edit } ] );
        expect( canvas.called( 'fillRect' ) ).toEqual( [ expect.objectContaining( { args: [ 200, 300, 120, 24 ], fillStyle: color } ) ] );
    } );

    it.each( [ 'mosaic', undefined, null, 'pixels' ] )( 'should draw a redaction saved as %s as 12 px squares', async mode => {
        const result = await render( [ { kind: 'rect', tool: 'redact', mode, rect: RECT } ] );
        const [ , shrink, enlarge ] = canvas.called( 'drawImage' );
        expect( shrink.args.slice( 1 ) ).toEqual( [ 200, 300, 120, 24, 0, 0, 10, 2 ] );
        expect( enlarge.canvas ).toBe( result );
        expect( enlarge.args.slice( 1 ) ).toEqual( [ 0, 0, 10, 2, 200, 300, 120, 24 ] );
        expect( canvas.called( 'fillRect' ) ).toHaveLength( 0 );
    } );

    it( 'should blur with room around the rectangle, so its edges stay covered', async () => {
        await render( [ { kind: 'rect', tool: 'redact', mode: 'blur', rect: RECT } ] );
        const [ , blur, place ] = canvas.called( 'drawImage' );
        expect( blur.filter ).toBe( 'blur(28px)' );
        expect( blur.args.slice( 1, 5 ) ).toEqual( [ 116, 216, 288, 192 ] );
        expect( place.args.slice( 1 ) ).toEqual( [ 84, 84, 120, 24, 200, 300, 120, 24 ] );
    } );

    it( 'should draw pen strokes and skip a single point', async () => {
        await render( [
            { kind: 'pen', points: [ { x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 } ] },
            { kind: 'pen', points: [ { x: 1, y: 2 } ] }
        ] );
        expect( canvas.called( 'lineTo' ).map( call => call.args ) ).toEqual( [ [ 3, 4 ], [ 5, 6 ] ] );
        expect( canvas.called( 'stroke' ) ).toHaveLength( 1 );
    } );

    it( 'should make a thumbnail from the top of a long page', async () => {
        const blob = await createThumbnail( await render( [] ) );
        expect( blob.size ).toBe( '640x400'.length );
        expect( canvas.called( 'drawImage' ).at( -1 ).args.slice( 1 ) ).toEqual( [ 0, 0, 1000, 625, 0, 0, 640, 400 ] );
    } );

    it( 'should not enlarge a small screenshot', async () => {
        canvas = installCanvas( { width: 300, height: 100 } );
        await createThumbnail( await render( [] ) );
        expect( canvas.called( 'drawImage' ).at( -1 ).args.slice( 1 ) ).toEqual( [ 0, 0, 300, 100, 0, 0, 300, 100 ] );
    } );

    it( 'should fail when the browser cannot create the image', async () => {
        await expect( canvasToBlob( { toBlob: callback => callback( null ) } ) ).rejects.toThrow( 'could not be created' );
    } );
} );
