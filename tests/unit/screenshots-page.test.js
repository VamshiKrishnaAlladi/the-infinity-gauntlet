const { BODY, createExtension, settle } = require( '../helpers/main-page' );
const { installCanvas } = require( '../helpers/canvas' );
const { getHiddenFocusable } = require( '../helpers/hidden-focus' );
const { autoAnswerDialogs } = require( '../helpers/dialog' );

const PICTURE = new Blob( [ 'picture' ], { type: 'image/png' } );
const COVERED = [ { id: 'e1', kind: 'rect', tool: 'redact', mode: 'solid', rect: { x: 0, y: 0, width: 9, height: 9 } } ];

describe( 'Screenshots page', () => {
    let extension;
    let store;
    let canvas;
    let addedListeners;
    let dialogs;

    async function openPage( { hash = '#/screenshots', items = [], before = () => { }, ...saved } = {} ) {
        history.replaceState( null, '', `/${hash}` );
        extension = createExtension( saved );
        document.body.innerHTML = BODY;
        await jest.isolateModulesAsync( async () => {
            store = require( '../../src/screenshot-store' );
            for ( const item of items ) {
                await store.createScreenshotLibraryItem( { originalBlob: PICTURE, thumbnailBlob: PICTURE, ...item } );
            }
            before( store );
            await require( '../../src/main' ).ready;
        } );
        await settle();
    }

    const at = day => new Date( 2024, 0, day, 9 ).getTime();
    const THREE = [
        { id: 'a', title: 'Budget', hostname: 'www.docs.example', createdAt: at( 1 ), updatedAt: at( 9 ) },
        { id: 'b', title: 'Map', hostname: 'maps.example', createdAt: at( 3 ) },
        { id: 'c', title: 'Alps', createdAt: at( 2 ) }
    ];
    const cards = () => [ ...document.querySelectorAll( '[aria-label="Screenshots"].shots > li' ) ];
    const titles = () => cards().map( card => card.querySelector( '.meta a' ).textContent );
    const named = name => document.querySelector( `[aria-label="${name}"]` );
    const button = ( text, root = document ) => [ ...root.querySelectorAll( 'button' ) ].find( element => element.textContent.startsWith( text ) );
    const tabs = () => [ ...document.querySelectorAll( '.tabs a' ) ];
    const alerts = () => [ ...document.querySelectorAll( '[role="alert"]:not([hidden])' ) ].map( element => element.textContent ).join();

    async function click( element ) {
        element.focus();
        element.click();
        await settle();
    }

    async function choose( title, action ) {
        await click( named( `Actions for ${title}` ) );
        await click( button( action, named( `Actions for ${title}` ).parentElement ) );
    }

    async function type( input, value, eventName = 'input' ) {
        input.value = value;
        input.dispatchEvent( new Event( eventName, { bubbles: true } ) );
        await settle();
    }

    beforeEach( () => {
        addedListeners = [];
        for ( const target of [ window, document ] ) {
            const add = target.addEventListener.bind( target );
            jest.spyOn( target, 'addEventListener' ).mockImplementation( ( eventName, listener, options ) => {
                addedListeners.push( [ target, eventName, listener ] );
                add( eventName, listener, options );
            } );
        }
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        canvas = installCanvas();
        window.scrollTo = jest.fn();
        dialogs = autoAnswerDialogs();
        URL.createObjectURL = jest.fn( () => 'blob:picture' );
        URL.revokeObjectURL = jest.fn();
        chrome.downloads.download.mockResolvedValue( 1 );
    } );

    afterEach( () => expect( getHiddenFocusable() ).toEqual( [] ) );

    afterEach( () => dialogs.stop() );

    afterEach( () => {
        store.__clearMemoryScreenshotLibrary();
        for ( const [ target, eventName, listener ] of addedListeners ) target.removeEventListener( eventName, listener );
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    describe( 'tabs', () => {
        it( 'should open the library first and keep the tab in the address', async () => {
            await openPage( { items: THREE } );
            expect( tabs().map( tab => [ tab.textContent, tab.getAttribute( 'aria-current' ) ] ) )
                .toEqual( [ [ 'Library', 'page' ], [ 'Options', null ] ] );

            await click( tabs()[ 1 ] );
            expect( location.hash ).toBe( '#/screenshots/options' );
            expect( tabs()[ 1 ].getAttribute( 'aria-current' ) ).toBe( 'page' );
            expect( document.activeElement ).toBe( tabs()[ 1 ] );
            expect( cards() ).toHaveLength( 0 );
            expect( extension.state.local.lastPage ).toBe( 'screenshots' );
        } );

        it( 'should open a linked tab, and the library for an unknown one', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            expect( named( 'Redaction style' ) ).not.toBeNull();
            location.hash = '#/screenshots/gone';
            await settle();
            expect( location.hash ).toBe( '#/screenshots' );
            expect( document.body.textContent ).toContain( 'No screenshots yet' );
        } );
    } );

    describe( 'library', () => {
        it( 'should show the newest capture first, whatever was edited last', async () => {
            await openPage( { items: THREE } );
            expect( titles() ).toEqual( [ 'Map', 'Alps', 'Budget' ] );
            expect( cards().map( card => card.querySelector( 'p' ).textContent ) )
                .toEqual( [ 'maps.example, 3 Jan 2024', '2 Jan 2024', 'docs.example, 1 Jan 2024' ] );
            expect( document.querySelector( '.finder p' ).textContent ).toBe( '3 screenshots, less than 1 MB on this computer' );
            const link = cards()[ 0 ].querySelector( '.meta a' );
            expect( link.getAttribute( 'href' ) ).toBe( 'chrome-extension://test/src/screenshot-review.html?id=b' );
            expect( link.hasAttribute( 'target' ) ).toBe( false );
        } );

        it( 'should give each screenshot one link, named by its title', async () => {
            await openPage( { items: THREE } );
            expect( cards().map( card => [ ...card.querySelectorAll( 'a' ) ].map( link => link.textContent ) ) )
                .toEqual( [ [ 'Map' ], [ 'Alps' ], [ 'Budget' ] ] );
            expect( cards().every( card => card.querySelector( '.pic img' ).alt === '' ) ).toBe( true );
        } );

        it( 'should sort, and search titles and sites', async () => {
            await openPage( { items: THREE } );
            const sort = document.getElementById( 'library-sort' );
            await type( sort, 'oldest', 'change' );
            expect( titles() ).toEqual( [ 'Budget', 'Alps', 'Map' ] );
            await type( sort, 'title', 'change' );
            expect( titles() ).toEqual( [ 'Alps', 'Budget', 'Map' ] );

            const search = document.getElementById( 'library-search' );
            await type( search, ' DOCS.ex ' );
            expect( titles() ).toEqual( [ 'Budget' ] );
            await type( search, 'invoice' );
            expect( document.body.textContent ).toContain( 'Nothing matches \u201cinvoice\u201d' );
            await click( button( 'Clear search' ) );
            expect( titles() ).toHaveLength( 3 );
            expect( document.activeElement ).toBe( search );
        } );

        it( 'should say so when the library does not open, and try again', async () => {
            let fail = true;
            await openPage( {
                items: THREE,
                before: loaded => {
                    const { listScreenshotLibraryItems } = loaded;
                    loaded.listScreenshotLibraryItems = async options => {
                        if ( fail ) throw new Error( 'Broken' );
                        return listScreenshotLibraryItems( options );
                    };
                }
            } );
            expect( document.body.textContent ).toContain( 'The library didn\u2019t open' );
            expect( document.querySelector( '.finder' ).hidden ).toBe( true );
            fail = false;
            await click( button( 'Try again' ) );
            expect( titles() ).toHaveLength( 3 );
        } );

        it( 'should delete only after asking', async () => {
            await openPage( { items: THREE } );
            dialogs.answerNext( 'Cancel' );
            await choose( 'Map', 'Delete' );
            expect( titles() ).toHaveLength( 3 );
            expect( dialogs.asked ).toEqual( [ [ 'Delete \u201cMap\u201d?', 'This can\u2019t be undone.' ] ] );

            await click( named( 'Actions for Map' ) );
            const remove = button( 'Delete', named( 'Actions for Map' ).parentElement );
            expect( remove.querySelector( '.icon' ).dataset.icon ).toBe( 'trash' );
            await click( remove );
            expect( titles() ).toEqual( [ 'Alps', 'Budget' ] );
            expect( document.activeElement ).toBe( document.querySelector( 'ul.shots' ) );
            await expect( store.countScreenshotLibraryItems() ).resolves.toBe( 2 );
        } );

        it( 'should export the edited image and, after a warning, the original', async () => {
            await openPage( { items: [ { ...THREE[ 0 ], edits: COVERED } ] } );
            await choose( 'Budget', 'Export' );
            expect( canvas.called( 'fillRect' ) ).toHaveLength( 1 );
            expect( dialogs.asked ).toEqual( [] );
            await choose( 'Budget', 'Export original' );
            expect( dialogs.asked ).toHaveLength( 1 );
            expect( chrome.downloads.download.mock.calls.map( ( [ { filename } ] ) => filename ) )
                .toEqual( [ '[2024-01-01 09.00.00 AM] Budget.png', '[2024-01-01 09.00.00 AM] Budget - original.png' ] );
        } );

        it( 'should say when a screenshot is gone or its file cannot be saved', async () => {
            await openPage( { items: THREE } );
            chrome.downloads.download.mockRejectedValueOnce( new Error( 'Disk full' ) );
            await choose( 'Map', 'Export' );
            expect( alerts() ).toContain( 'Couldn\u2019t export it. Disk full' );
            await store.deleteScreenshotLibraryItem( 'b' );
            await choose( 'Map', 'Export' );
            expect( alerts() ).toContain( 'isn\u2019t in the library any more' );
        } );

        it( 'should draw an older picture again, so a redaction is never shown uncovered', async () => {
            await openPage( { items: [ { ...THREE[ 0 ], edits: COVERED, thumbnailBlob: undefined } ] } );
            expect( canvas.called( 'fillRect' ) ).toHaveLength( 1 );
            expect( URL.createObjectURL ).toHaveBeenCalledTimes( 1 );
            expect( URL.createObjectURL.mock.calls[ 0 ][ 0 ] ).not.toBe( PICTURE );
            const saved = await store.getScreenshotLibraryItem( 'a' );
            expect( saved ).toMatchObject( { isThumbnailCurrent: true, updatedAt: at( 9 ), edits: COVERED } );
            expect( saved.originalBlob ).toBe( PICTURE );
        } );

        it( 'should show changes made elsewhere when someone comes back', async () => {
            await openPage( { items: THREE } );
            const kept = cards()[ 1 ];
            await store.updateScreenshotLibraryItem( 'b', { title: 'City map' } );
            document.dispatchEvent( new Event( 'visibilitychange' ) );
            await settle();
            expect( titles() ).toEqual( [ 'City map', 'Alps', 'Budget' ] );
            expect( cards()[ 1 ] ).toBe( kept );
        } );
    } );

    describe( 'options', () => {
        const pressed = name => named( name ).querySelector( '[aria-pressed="true"]' ).textContent;
        const detailsOf = name => named( name ).closest( '.rows > *' ).querySelector( '.row-details' )?.textContent;

        it( 'should start with the full page, Solid and the capture time', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            expect( [ pressed( 'Capture button takes' ), pressed( 'Redaction style' ) ] ).toEqual( [ 'Full page', 'Solid' ] );
            expect( [ ...named( 'Redaction style' ).children ].map( option => option.textContent ) ).toEqual( [ 'Solid', 'Mosaic', 'Blur' ] );
            expect( named( 'Add the capture time to the file name' ).checked ).toBe( true );
            expect( document.body.textContent ).toContain( '[2026-12-24 06.42.10 PM] How gauntlets were made.png' );
        } );

        it( 'should describe only the redaction style, with its safety note whichever style is chosen', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            expect( detailsOf( 'Capture button takes' ) ).toBeUndefined();
            const note = 'Solid is safest. Text under Mosaic or Blur may still be readable.';
            expect( detailsOf( 'Redaction style' ) ).toBe( note );
            await click( button( 'Blur' ) );
            expect( detailsOf( 'Redaction style' ) ).toBe( note );
        } );

        it( 'should save each choice', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            await click( button( 'Visible area' ) );
            await click( button( 'Blur' ) );
            expect( extension.state.synced ).toMatchObject( { screenshotCaptureMode: 'visible-area', screenshotRedactionStyle: 'blur' } );
            expect( [ pressed( 'Capture button takes' ), pressed( 'Redaction style' ) ] ).toEqual( [ 'Visible area', 'Blur' ] );

            await click( named( 'Add the capture time to the file name' ) );
            expect( extension.state.local.screenshotIncludeTimestamp ).toBe( false );
            expect( detailsOf( 'Add the capture time to the file name' ) ).toBe( 'How gauntlets were made.png' );
        } );

        it( 'should keep the old choice when saving fails', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            chrome.storage.sync.set.mockRejectedValueOnce( new Error( 'Full' ) );
            await click( button( 'Mosaic' ) );
            expect( pressed( 'Redaction style' ) ).toBe( 'Solid' );
            expect( alerts() ).toContain( 'Couldn\u2019t save it. Full' );
        } );

        it( 'should follow the editor\u2019s capture time switch, even with the focus still on this one', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            const control = named( 'Add the capture time to the file name' );
            await click( control );
            expect( document.activeElement ).toBe( control );
            extension.write( extension.state.local, 'local', { screenshotIncludeTimestamp: true } );
            await settle();
            expect( [ control.checked, document.activeElement ] ).toEqual( [ true, control ] );
            expect( detailsOf( 'Add the capture time to the file name' ) ).toContain( '[2026-12-24' );
        } );

        it( 'should not take the focus from a style when settings change elsewhere', async () => {
            await openPage( { hash: '#/screenshots/options' } );
            const solid = button( 'Solid' );
            solid.focus();
            extension.write( extension.state.synced, 'sync', { screenshotRedactionStyle: 'mosaic' } );
            await settle();
            expect( document.activeElement ).toBe( solid );
        } );

        it( 'should follow a change from another tab and ignore a style it does not know', async () => {
            await openPage( { hash: '#/screenshots/options', synced: { screenshotRedactionStyle: 'glitter' } } );
            expect( pressed( 'Redaction style' ) ).toBe( 'Solid' );
            extension.write( extension.state.synced, 'sync', { screenshotRedactionStyle: 'mosaic' } );
            await settle();
            expect( pressed( 'Redaction style' ) ).toBe( 'Mosaic' );
        } );
    } );
} );
