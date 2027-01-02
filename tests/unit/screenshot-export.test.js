const { installCanvas } = require( '../helpers/canvas' );
const { autoAnswerDialogs } = require( '../helpers/dialog' );
const { exportCanvas, exportEdited, exportOriginal } = require( '../../src/tools/screenshots/export' );

describe( 'Screenshot export', () => {
    const item = {
        title: 'Plans: draft 2',
        createdAt: new Date( 2026, 11, 24, 18, 42, 10 ).getTime(),
        originalBlob: new Blob( [ 'original' ] ),
        edits: [ { kind: 'rect', tool: 'redact', mode: 'solid', rect: { x: 0, y: 0, width: 9, height: 9 } } ]
    };
    let dialogs;
    const savedNames = () => chrome.downloads.download.mock.calls.map( ( [ { filename } ] ) => filename );

    beforeEach( () => {
        jest.useFakeTimers();
        installCanvas();
        URL.createObjectURL = jest.fn( () => 'blob:image' );
        URL.revokeObjectURL = jest.fn();
        dialogs = autoAnswerDialogs();
        chrome.storage.local.get.mockResolvedValue( {} );
        chrome.downloads.download.mockResolvedValue( 1 );
    } );

    afterEach( () => {
        dialogs.stop();
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    it( 'should name the file the same from the editor and the library, with the capture time', async () => {
        await exportEdited( item );
        await exportCanvas( document.createElement( 'canvas' ), item );
        expect( savedNames() ).toEqual( Array( 2 ).fill( '[2026-12-24 06.42.10 PM] Plans draft 2.png' ) );
    } );

    it( 'should leave the time out when that is switched off', async () => {
        chrome.storage.local.get.mockResolvedValue( { screenshotIncludeTimestamp: false } );
        await exportEdited( item );
        await exportOriginal( item );
        expect( savedNames() ).toEqual( [ 'Plans draft 2.png', 'Plans draft 2 - original.png' ] );
    } );

    it( 'should export with the time when the setting cannot be read', async () => {
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        chrome.storage.local.get.mockRejectedValue( new Error( 'Broken' ) );
        await exportEdited( item );
        expect( savedNames()[ 0 ] ).toContain( '06.42.10 PM' );
    } );

    it( 'should export the original only after a warning', async () => {
        dialogs.answerNext( 'Cancel' );
        await expect( exportOriginal( item ) ).resolves.toBe( false );
        expect( chrome.downloads.download ).not.toHaveBeenCalled();

        await expect( exportOriginal( item ) ).resolves.toBe( true );
        expect( dialogs.asked ).toEqual( [
            [ 'Export the original image?', 'It shows everything you covered.' ],
            [ 'Export the original image?', 'It shows everything you covered.' ]
        ] );
        expect( URL.createObjectURL ).toHaveBeenCalledWith( item.originalBlob );
    } );

    it( 'should not warn when nothing was covered', async () => {
        await expect( exportOriginal( { ...item, edits: [] } ) ).resolves.toBe( true );
        expect( dialogs.asked ).toEqual( [] );
    } );

    it( 'should free the image after the download has had time to start', async () => {
        chrome.downloads.download.mockRejectedValue( new Error( 'Blocked' ) );
        await expect( exportEdited( item ) ).rejects.toThrow( 'Blocked' );
        expect( URL.revokeObjectURL ).not.toHaveBeenCalled();
        jest.runAllTimers();
        expect( URL.revokeObjectURL ).toHaveBeenCalledWith( 'blob:image' );
    } );
} );
