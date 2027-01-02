jest.mock( '../../src/editor/navigation', () => ( { goTo: jest.fn(), replaceWith: jest.fn(), reload: jest.fn() } ) );

const fs = require( 'fs' );
const path = require( 'path' );
const { installCanvas } = require( '../helpers/canvas' );
const { getHiddenFocusable } = require( '../helpers/hidden-focus' );
const { autoAnswerDialogs } = require( '../helpers/dialog' );

const BODY = fs.readFileSync( path.join( __dirname, '../../src/screenshot-review.html' ), 'utf8' )
    .match( /<body>([\s\S]*)<\/body>/ )[ 1 ]
    .replace( /<script[\s\S]*<\/script>/, '' );
const ORIGINAL = new Blob( [ 'original' ], { type: 'image/png' } );
const LIBRARY = 'chrome-extension://test/src/main.html#/screenshots';
const RECT = { x: 100, y: 100, width: 300, height: 200 };
const REDACTION = { id: 'r1', kind: 'rect', tool: 'redact', mode: 'solid', rect: RECT };

describe( 'Screenshot editor', () => {
    let store;
    let dialogs;
    let navigation;
    let canvas;
    let addedListeners;
    let stageWidth;

    const settle = async () => { for ( let turn = 0; turn < 60; turn++ ) await Promise.resolve(); };
    const waitForSave = async () => { await jest.advanceTimersByTimeAsync( 1000 ); await settle(); };
    const saved = ( id = 'shot' ) => store.getScreenshotLibraryItem( id );

    async function openEditor( { item = {}, others = [], id = 'shot', settings = {}, local = {}, before = () => { } } = {} ) {
        history.replaceState( null, '', id ? `/?id=${id}` : '/' );
        document.body.innerHTML = BODY;
        chrome.storage.sync.get.mockResolvedValue( settings );
        chrome.storage.local.get.mockImplementation( async () => ( { ...local } ) );
        chrome.storage.local.set.mockImplementation( async changes => { Object.assign( local, changes ); } );
        await jest.isolateModulesAsync( async () => {
            store = require( '../../src/screenshot-store' );
            navigation = require( '../../src/editor/navigation' );
            for ( const entry of [ { id: 'shot', title: 'Plans', createdAt: new Date( 2026, 0, 2, 9 ).getTime(), ...item }, ...others ] ) {
                await store.createScreenshotLibraryItem( { originalBlob: ORIGINAL, ...entry } );
            }
            before();
            await require( '../../src/screenshot-review' ).ready;
        } );
        await settle();
    }

    const picture = () => document.querySelector( '.picture' );
    const byLabel = label => document.querySelector( `[aria-label="${label}"]` );
    const button = ( text, root = document ) => [ ...root.querySelectorAll( 'button' ) ].find( element => element.textContent.startsWith( text ) );
    const status = () => document.querySelector( '.save-status' ).textContent;
    const box = () => document.querySelector( '.selection-box' );
    const problem = () => document.querySelector( '.eproblem' ).textContent;

    async function click( element ) {
        element.focus();
        element.click();
        await settle();
    }

    // The picture is 1000 px wide and shown at 500 px, so one pixel on screen is two in the picture.
    function point( type, { x, y }, options = {} ) {
        const event = new MouseEvent( type, { bubbles: true, cancelable: true, clientX: x / 2, clientY: y / 2, button: 0, ...options } );
        picture().dispatchEvent( event );
        return event;
    }

    async function drag( from, to, options ) {
        point( 'pointerdown', from, options );
        point( 'pointermove', to, options );
        point( 'pointerup', to, options );
        await settle();
    }

    async function press( key, options = {}, target = document.body ) {
        const event = new KeyboardEvent( 'keydown', { key, bubbles: true, cancelable: true, ...options } );
        target.dispatchEvent( event );
        await settle();
        return event;
    }

    beforeEach( () => {
        jest.useFakeTimers();
        addedListeners = [];
        for ( const target of [ window, document ] ) {
            const add = target.addEventListener.bind( target );
            jest.spyOn( target, 'addEventListener' ).mockImplementation( ( type, listener, options ) => {
                addedListeners.push( [ target, type, listener ] );
                add( type, listener, options );
            } );
        }
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        canvas = installCanvas( { width: 1000, height: 2000 } );
        stageWidth = 500;
        jest.spyOn( Element.prototype, 'clientWidth', 'get' ).mockImplementation( () => stageWidth );
        jest.spyOn( HTMLCanvasElement.prototype, 'getBoundingClientRect' ).mockReturnValue( { left: 0, top: 0, width: 500, height: 1000 } );
        URL.createObjectURL = jest.fn( () => 'blob:image' );
        URL.revokeObjectURL = jest.fn();
        dialogs = autoAnswerDialogs();
        chrome.downloads.download.mockResolvedValue( 1 );
    } );

    afterEach( () => expect( getHiddenFocusable() ).toEqual( [] ) );

    afterEach( () => dialogs.stop() );

    afterEach( () => {
        store.__clearMemoryScreenshotLibrary();
        for ( const [ target, type, listener ] of addedListeners ) target.removeEventListener( type, listener );
        jest.restoreAllMocks();
        jest.useRealTimers();
        document.body.innerHTML = '';
        delete navigator.clipboard;
        delete globalThis.ClipboardItem;
    } );

    describe( 'opening', () => {
        it( 'should show the title, its place in the library and the tools', async () => {
            await openEditor( { others: [ { id: 'new', title: 'New', createdAt: Date.UTC( 2026, 5, 1 ) }, { id: 'old', title: 'Old', createdAt: 5, updatedAt: Date.now() } ] } );
            expect( document.title ).toBe( 'Plans - Infinity Gauntlet' );
            expect( byLabel( 'Screenshot title' ).value ).toBe( 'Plans' );
            expect( status() ).toBe( 'Saved' );
            expect( document.querySelector( '.num' ).textContent ).toBe( '2 of 3' );
            expect( [ byLabel( 'Undo' ).disabled, byLabel( 'Redo' ).disabled, button( 'Reset' ).disabled ] ).toEqual( [ true, true, true ] );
            expect( button( 'Redact' ).getAttribute( 'aria-pressed' ) ).toBe( 'true' );
        } );

        it( 'should say when the picture is incomplete, and keep saying it after a change is saved', async () => {
            const note = () => document.querySelector( '.enote' )?.textContent;
            await openEditor( { item: { note: 'cut-short' } } );
            expect( note() ).toContain( 'shows only the first part' );
            expect( document.getElementById( 'announcement' ).textContent ).toContain( note() );
            await drag( { x: 100, y: 100 }, { x: 300, y: 200 } );
            await waitForSave();
            expect( [ status(), note(), ( await saved() ).note ] ).toEqual( [ 'Saved', store.CAPTURE_NOTES[ 'cut-short' ], 'cut-short' ] );
        } );

        it.each( [ [ 'a complete picture', undefined ], [ 'an unknown reason', 'other' ] ] )( 'should add no line for %s', async ( _name, note ) => {
            await openEditor( { item: { note } } );
            expect( document.querySelector( '.enote' ) ).toBeNull();
        } );

        it( 'should draw saved edits of every kind, including one without a style', async () => {
            const edits = [
                REDACTION, { ...REDACTION, id: 'r2', mode: 'mosaic' }, { ...REDACTION, id: 'r3', mode: 'blur' }, { ...REDACTION, id: 'r4', mode: undefined },
                { ...REDACTION, id: 'h1', tool: 'highlight', mode: null }, { id: 'p1', kind: 'pen', color: '#ef4444', width: 6, points: [ { x: 1, y: 1 }, { x: 9, y: 9 } ] }
            ];
            await openEditor( { item: { edits } } );
            expect( canvas.called( 'fillRect' ).map( call => call.fillStyle ) ).toEqual( [ '#000000', 'rgba(250, 204, 21, 0.35)' ] );
            expect( canvas.called( 'drawImage' ).filter( call => call.filter ) ).toHaveLength( 1 );
            expect( canvas.called( 'stroke' ) ).toHaveLength( 1 );
            expect( ( await saved() ).edits ).toEqual( JSON.parse( JSON.stringify( edits ) ) );
        } );

        it( 'should save a small picture for a new capture without marking it as changed', async () => {
            await openEditor( { item: { updatedAt: 1234 } } );
            expect( await saved() ).toMatchObject( { isThumbnailCurrent: true, updatedAt: 1234 } );
        } );

        it.each( [ [ 'no longer there', 'gone' ], [ 'missing from the address', '' ] ] )( 'should say so when the screenshot is %s', async ( name, id ) => {
            await openEditor( { id } );
            expect( document.querySelector( 'h1' ).textContent ).toBe( 'This screenshot isn\u2019t in the library' );
            expect( document.querySelector( '.stage a' ).getAttribute( 'href' ) ).toBe( LIBRARY );
            expect( [ ...document.querySelectorAll( '.ebar .btn' ) ].filter( element => element.tagName === 'BUTTON' && !element.disabled ) ).toEqual( [] );
        } );

        it( 'should offer another try when the picture does not open', async () => {
            await openEditor( { before: () => { globalThis.createImageBitmap.mockRejectedValue( new Error( 'Broken' ) ); } } );
            expect( document.querySelector( 'h1' ).textContent ).toBe( 'This screenshot didn\u2019t open' );
            await click( button( 'Try again' ) );
            expect( navigation.reload ).toHaveBeenCalled();
        } );
    } );

    describe( 'size on screen', () => {
        it.each( [ [ 1024, 24, 976 ], [ 640, 16, 608 ], [ 280, 16, 248 ], [ 2000, 24, 1000 ] ] )(
            'should keep the proportions in a stage of %i px with %i px of padding', async ( width, padding, expected ) => {
                await openEditor();
                stageWidth = width;
                document.querySelector( '.stage' ).style.padding = `${padding}px`;
                window.dispatchEvent( new Event( 'resize' ) );
                expect( picture().style.width ).toBe( `${expected}px` );
                expect( picture().style.height ).toBe( `${expected * 2}px` );
            }
        );
    } );

    describe( 'drawing', () => {
        it( 'should cover with the style from Options', async () => {
            await openEditor( { settings: { screenshotRedactionStyle: 'mosaic' } } );
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await waitForSave();
            expect( ( await saved() ).edits ).toEqual( [ { id: expect.any( String ), kind: 'rect', tool: 'redact', mode: 'mosaic', rect: RECT } ] );
        } );

        it.each( [ [ 'left', -97, 139, '105px' ], [ 'right', 300, 536, '-44px' ], [ 'neither', 100, 336, '' ] ] )( 'should keep a menu on the page when it passes the edge on the %s', async ( _side, left, right, moved ) => {
            await openEditor();
            jest.spyOn( HTMLElement.prototype, 'getBoundingClientRect' ).mockReturnValue( { left, right, top: 0, bottom: 100 } );
            await click( byLabel( 'More export options' ) );
            expect( document.querySelector( '.menu:not([hidden])' ).style.translate ?? '' ).toBe( moved );
        } );

        it( 'should start with Solid, and use another style once chosen', async () => {
            await openEditor();
            expect( byLabel( 'Redaction style: Solid' ) ).not.toBeNull();
            await click( button( 'Pen' ) );
            await click( byLabel( 'Redaction style: Solid' ) );
            const menu = byLabel( 'Redaction style' );
            expect( [ ...menu.children ].map( item => item.getAttribute( 'aria-checked' ) ) ).toEqual( [ 'true', 'false', 'false' ] );
            expect( menu.parentElement.textContent ).toContain( 'Solid is safest. Text under Mosaic or Blur may still be readable.' );
            await click( button( 'Blur', menu ) );
            expect( byLabel( 'Redaction style: Blur' ) ).not.toBeNull();
            expect( button( 'Redact' ).getAttribute( 'aria-pressed' ) ).toBe( 'true' );
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await waitForSave();
            expect( ( await saved() ).edits[ 0 ].mode ).toBe( 'blur' );
            expect( chrome.storage.sync.set ).not.toHaveBeenCalled();
        } );

        it.each( [ 'Pen', 'Highlight', 'Redact' ] )( 'should not move a redaction when drawing over it with %s', async tool => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            await click( button( tool ) );
            for ( const start of [ { x: 200, y: 200 }, { x: 400, y: 300 } ] ) await drag( start, { x: 700, y: 900 } );
            await waitForSave();
            const { edits } = await saved();
            expect( edits ).toHaveLength( 3 );
            expect( edits[ 0 ].rect ).toEqual( RECT );
        } );

        it.each( [ [ 'right-click', { button: 2 } ], [ 'Ctrl+click', { ctrlKey: true } ] ] )( 'should not draw on %s', async ( name, options ) => {
            await openEditor();
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 }, options );
            expect( byLabel( 'Undo' ).disabled ).toBe( true );
        } );

        it( 'should ignore a click that draws nothing', async () => {
            await openEditor();
            for ( const tool of [ 'Redact', 'Pen' ] ) {
                await click( button( tool ) );
                point( 'pointerdown', { x: 100, y: 100 } );
                point( 'pointerup', { x: 100, y: 100 } );
            }
            expect( byLabel( 'Undo' ).disabled ).toBe( true );
        } );
    } );

    describe( 'changing', () => {
        it( 'should move and resize only with Select, as one undo step each', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            await click( button( 'Select' ) );
            await drag( { x: 200, y: 200 }, { x: 220, y: 230 } );
            await drag( { x: 420, y: 330 }, { x: 520, y: 430 } );
            await waitForSave();
            expect( ( await saved() ).edits[ 0 ].rect ).toEqual( { x: 120, y: 130, width: 400, height: 300 } );
            await click( byLabel( 'Undo' ) );
            await click( byLabel( 'Undo' ) );
            expect( byLabel( 'Undo' ).disabled ).toBe( true );
            await waitForSave();
            expect( ( await saved() ).edits[ 0 ].rect ).toEqual( RECT );
        } );

        it( 'should change the style of a selected redaction and remove it', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            expect( box().hidden ).toBe( true );
            const event = point( 'contextmenu', { x: 200, y: 200 } );
            expect( event.defaultPrevented ).toBe( true );
            expect( box().hidden ).toBe( false );
            await click( button( 'Style: Solid' ) );
            await click( button( 'Mosaic', box() ) );
            await waitForSave();
            expect( ( await saved() ).edits[ 0 ].mode ).toBe( 'mosaic' );
            expect( button( 'Style: Mosaic' ) ).toBeDefined();

            await click( byLabel( 'Remove redaction' ) );
            expect( box().hidden ).toBe( true );
            expect( document.activeElement ).toBe( button( 'Redact' ) );
            await waitForSave();
            expect( ( await saved() ).edits ).toEqual( [] );
        } );

        it( 'should offer no style for a highlight, and nothing on an empty spot', async () => {
            await openEditor( { item: { edits: [ { ...REDACTION, tool: 'highlight', mode: null } ] } } );
            expect( point( 'contextmenu', { x: 900, y: 900 } ).defaultPrevented ).toBe( false );
            point( 'contextmenu', { x: 200, y: 200 } );
            expect( button( 'Style' ).parentElement.hidden ).toBe( true );
            expect( byLabel( 'Remove highlight' ) ).not.toBeNull();
        } );

        it( 'should undo, redo and remove from the keyboard, but not while typing', async () => {
            await openEditor();
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            expect( ( await press( 'Backspace', {}, byLabel( 'Screenshot title' ) ) ).defaultPrevented ).toBe( false );
            expect( box().hidden ).toBe( false );

            await press( 'Backspace' );
            expect( button( 'Reset' ).disabled ).toBe( true );
            await press( 'z', { metaKey: true } );
            expect( button( 'Reset' ).disabled ).toBe( false );
            await press( 'z', { metaKey: true, shiftKey: true } );
            expect( button( 'Reset' ).disabled ).toBe( true );
            await press( 'z', { ctrlKey: true } );
            await press( 'y', { ctrlKey: true } );
            expect( button( 'Reset' ).disabled ).toBe( true );
        } );

        it( 'should reset everything, and undo that', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            await click( button( 'Reset' ) );
            await waitForSave();
            expect( ( await saved() ).edits ).toEqual( [] );
            await click( byLabel( 'Undo' ) );
            await waitForSave();
            expect( ( await saved() ).edits ).toEqual( [ REDACTION ] );
        } );

        it( 'should keep 100 undo steps', async () => {
            await openEditor();
            for ( let step = 0; step < 105; step++ ) await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            let count = 0;
            for ( ; !byLabel( 'Undo' ).disabled; count++ ) await click( byLabel( 'Undo' ) );
            expect( count ).toBe( 100 );
        } );
    } );

    describe( 'drawing and changing from the keyboard', () => {
        const key = ( name, options ) => press( name, options, picture() );
        const keys = async ( name, count, options ) => { for ( let index = 0; index < count; index++ ) await key( name, options ); };
        const said = () => document.getElementById( 'announcement' ).textContent.trim();
        const rects = async () => { await waitForSave(); return ( await saved() ).edits.map( edit => edit.rect ); };
        const isPressed = text => button( text ).getAttribute( 'aria-pressed' );

        beforeEach( () => {
            jest.spyOn( HTMLElement.prototype, 'getBoundingClientRect' ).mockReturnValue( { left: 0, top: 0, right: 500, bottom: 400, width: 500, height: 400 } );
            HTMLCanvasElement.prototype.getBoundingClientRect.mockReturnValue( { left: 0, top: -100, right: 500, bottom: 900, width: 500, height: 1000 } );
        } );

        it( 'should be reachable, named and explained', async () => {
            await openEditor();
            expect( [ picture().tabIndex, picture().getAttribute( 'role' ), picture().getAttribute( 'aria-label' ) ] ).toEqual( [ 0, 'application', 'Picture' ] );
            const help = document.getElementById( picture().getAttribute( 'aria-describedby' ) );
            expect( help.textContent ).toContain( 'Enter: add a redaction' );
            expect( help.hidden ).toBe( true );
            picture().focus();
            await key( 's' );
            expect( help.hidden ).toBe( false );
            expect( help.textContent ).toContain( 'Shift+arrows: resize' );
            picture().blur();
            expect( help.hidden ).toBe( true );
        } );

        it( 'should add a redaction in the middle of what is on screen, then move and resize it', async () => {
            await openEditor( { settings: { screenshotRedactionStyle: 'blur' } } );
            await key( 'Enter' );
            expect( said() ).toBe( 'Redaction added. Arrow keys move it. Shift and arrow keys resize it.' );
            expect( isPressed( 'Select' ) ).toBe( 'true' );
            expect( await rects() ).toEqual( [ { x: 340, y: 540, width: 320, height: 120 } ] );
            expect( ( await saved() ).edits[ 0 ].mode ).toBe( 'blur' );

            await keys( 'ArrowRight', 3 );
            await key( 'ArrowUp', { altKey: true } );
            await keys( 'ArrowDown', 2, { shiftKey: true } );
            await key( 'ArrowLeft', { shiftKey: true, altKey: true } );
            expect( await rects() ).toEqual( [ { x: 400, y: 538, width: 318, height: 160 } ] );
            expect( said() ).toBe( '318 wide, 160 high' );
        } );

        it( 'should undo a whole move and a whole resize at a time', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            await key( 's' );
            await key( 'Enter' );
            await keys( 'ArrowRight', 5 );
            await keys( 'ArrowRight', 5, { shiftKey: true } );
            await key( 'z', { metaKey: true } );
            expect( await rects() ).toEqual( [ { ...RECT, x: 200 } ] );
            await key( 'z', { metaKey: true } );
            expect( await rects() ).toEqual( [ RECT ] );
            expect( byLabel( 'Undo' ).disabled ).toBe( true );
            expect( said() ).toBe( 'Undone.' );
        } );

        it( 'should stay inside the picture and never turn inside out', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            await key( 's' );
            await key( 'Enter' );
            await keys( 'ArrowLeft', 8 );
            await keys( 'ArrowUp', 8 );
            expect( await rects() ).toEqual( [ { x: 0, y: 0, width: 300, height: 200 } ] );
            await keys( 'ArrowRight', 60, { shiftKey: true } );
            await keys( 'ArrowUp', 20, { shiftKey: true } );
            expect( await rects() ).toEqual( [ { x: 0, y: 0, width: 1000, height: 2 } ] );
        } );

        it( 'should not count a key press at the edge as a change', async () => {
            await openEditor( { item: { edits: [ { ...REDACTION, rect: { ...RECT, x: 0 } } ] } } );
            await key( 's' );
            await key( 'Enter' );
            await key( 'ArrowLeft' );
            expect( [ byLabel( 'Undo' ).disabled, status() ] ).toEqual( [ true, 'Saved' ] );
        } );

        it( 'should go through the boxes in both directions, and remove one', async () => {
            const lower = { ...REDACTION, id: 'low', tool: 'highlight', mode: null, rect: { ...RECT, y: 900 } };
            await openEditor( { item: { edits: [ lower, REDACTION, { id: 'p', kind: 'pen', color: '#ef4444', width: 6, points: [ { x: 1, y: 1 }, { x: 9, y: 9 } ] } ] } } );
            await key( 's' );
            await key( 'Enter' );
            expect( said() ).toBe( 'Redaction, Solid, 1 of 2' );
            document.querySelector( '.stage' ).scrollTop = 0;
            await key( 'Enter' );
            expect( said() ).toBe( 'Highlight, 2 of 2' );
            expect( document.querySelector( '.stage' ).scrollTop ).toBe( 114 );
            await key( 'Enter' );
            await key( 'Enter', { shiftKey: true } );
            expect( said() ).toBe( 'Highlight, 2 of 2' );
            await key( 'Delete' );
            expect( said() ).toBe( 'Removed.' );
            expect( await rects() ).toEqual( [ RECT, undefined ] );
            await key( 'Enter' );
            await key( 'Escape' );
            expect( [ said(), box().hidden ] ).toEqual( [ 'Nothing selected.', true ] );
        } );

        it( 'should leave the arrow keys to scrolling unless a box can be moved', async () => {
            await openEditor();
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            expect( ( await key( 'ArrowDown' ) ).defaultPrevented ).toBe( false );
            await key( 's' );
            expect( ( await key( 'ArrowDown', { metaKey: true } ) ).defaultPrevented ).toBe( false );
            await key( 'Escape' );
            expect( ( await key( 'ArrowDown' ) ).defaultPrevented ).toBe( false );
            expect( ( await rects() )[ 0 ].y ).toBe( 300 );
        } );

        it( 'should choose tools, say that the pen needs a mouse, and say when there is nothing to select', async () => {
            await openEditor();
            for ( const [ letter, name ] of [ [ 'h', 'Highlight' ], [ 'r', 'Redact' ], [ 'p', 'Pen' ], [ 's', 'Select' ] ] ) {
                await key( letter );
                expect( isPressed( name ) ).toBe( 'true' );
                expect( said() ).toBe( `${name} tool` );
            }
            await key( 'Enter' );
            expect( said() ).toBe( 'There are no boxes to select.' );
            await key( 'p' );
            await key( 'Enter' );
            expect( said() ).toContain( 'The pen needs a mouse or trackpad' );
            await key( 'h' );
            await key( 'Enter' );
            await waitForSave();
            expect( ( await saved() ).edits ).toEqual( [ expect.objectContaining( { tool: 'highlight', mode: null } ) ] );
        } );

        it( 'should not take letters or arrows from the title', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            for ( const name of [ 'h', 'Enter', 'ArrowDown' ] ) await press( name, {}, byLabel( 'Screenshot title' ) );
            expect( isPressed( 'Redact' ) ).toBe( 'true' );
            expect( await rects() ).toEqual( [ RECT ] );
        } );
    } );

    describe( 'saving', () => {
        it( 'should save the picture together with the edits', async () => {
            await openEditor();
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            expect( status() ).toBe( 'Saving\u2026' );
            await waitForSave();
            expect( status() ).toBe( 'Saved' );
            expect( ( await saved() ).isThumbnailCurrent ).toBe( true );
        } );

        it( 'should save a cleaned-up title, and put it back on Escape', async () => {
            await openEditor();
            const title = byLabel( 'Screenshot title' );
            title.value = '  New   name ';
            title.dispatchEvent( new Event( 'change' ) );
            await waitForSave();
            expect( [ title.value, ( await saved() ).title, document.title ] ).toEqual( [ 'New name', 'New name', 'New name - Infinity Gauntlet' ] );
            title.value = 'Oops';
            await press( 'Escape', {}, title );
            expect( title.value ).toBe( 'New name' );
        } );

        it( 'should say when it could not save, warn before closing, and recover', async () => {
            await openEditor();
            const { updateScreenshotLibraryItem } = store;
            store.updateScreenshotLibraryItem = async () => { throw new Error( 'Disk full' ); };
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await waitForSave();
            expect( [ status(), problem() ] ).toEqual( [ 'Not saved', 'Couldn\u2019t save your changes. Disk full' ] );

            store.updateScreenshotLibraryItem = updateScreenshotLibraryItem;
            const closing = new Event( 'beforeunload', { cancelable: true } );
            window.dispatchEvent( closing );
            expect( closing.defaultPrevented ).toBe( true );
            await settle();
            expect( [ status(), problem() ] ).toEqual( [ 'Saved', '' ] );
            const closingAgain = new Event( 'beforeunload', { cancelable: true } );
            window.dispatchEvent( closingAgain );
            expect( closingAgain.defaultPrevented ).toBe( false );
        } );

        it( 'should explain that a screenshot deleted elsewhere cannot be saved', async () => {
            await openEditor();
            await store.deleteScreenshotLibraryItem( 'shot' );
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await waitForSave();
            expect( problem() ).toContain( 'deleted in another tab' );
        } );
    } );

    describe( 'leaving', () => {
        const others = [ { id: 'new', title: 'New', createdAt: Date.UTC( 2026, 5, 1 ) }, { id: 'old', title: 'Old', createdAt: 5 } ];

        it( 'should save before going back to the library', async () => {
            await openEditor();
            const back = byLabel( 'Back to library' );
            expect( [ back.textContent, back.title ] ).toEqual( [ '', 'Back to library' ] );
            expect( back.getAttribute( 'href' ) ).toBe( LIBRARY );
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await click( back );
            expect( navigation.goTo ).toHaveBeenCalledWith( LIBRARY );
            expect( ( await saved() ).edits ).toHaveLength( 1 );
        } );

        it( 'should go to the newer and older screenshot by capture time', async () => {
            await openEditor( { others } );
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await click( byLabel( 'Newer screenshot' ) );
            await click( byLabel( 'Older screenshot' ) );
            expect( navigation.goTo.mock.calls.map( ( [ address ] ) => address.split( '=' )[ 1 ] ) ).toEqual( [ 'new', 'old' ] );
            expect( ( await saved() ).edits ).toHaveLength( 1 );
        } );

        it( 'should delete only after asking, then return to the library', async () => {
            await openEditor();
            dialogs.answerNext( 'Cancel' );
            await click( byLabel( 'Delete screenshot' ) );
            expect( await saved() ).not.toBeNull();
            expect( dialogs.asked[ 0 ] ).toEqual( [ expect.stringMatching( /^Delete \u201c.*\u201d\?$/ ), 'This can\u2019t be undone.' ] );
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await click( byLabel( 'Delete screenshot' ) );
            await waitForSave();
            expect( await saved() ).toBeNull();
            expect( navigation.replaceWith ).toHaveBeenCalledWith( LIBRARY );
        } );
    } );

    describe( 'copying and exporting', () => {
        it( 'should copy the edited picture at full size', async () => {
            const write = jest.fn().mockResolvedValue();
            Object.defineProperty( navigator, 'clipboard', { configurable: true, value: { write } } );
            globalThis.ClipboardItem = jest.fn( function( parts ) { this.parts = parts; } );
            await openEditor( { item: { edits: [ REDACTION ] } } );
            await click( button( 'Copy' ) );
            const blob = await write.mock.calls[ 0 ][ 0 ][ 0 ].parts[ 'image/png' ];
            expect( blob.size ).toBe( '1000x2000'.length );
            expect( button( 'Copied' ) ).toBeDefined();
            await jest.advanceTimersByTimeAsync( 2000 );
            expect( button( 'Copied' ) ).toBeUndefined();
            expect( chrome.downloads.download ).not.toHaveBeenCalled();
        } );

        it( 'should say when the browser cannot copy images', async () => {
            await openEditor();
            await click( button( 'Copy' ) );
            expect( problem() ).toContain( 'can\u2019t copy images' );
        } );

        it( 'should export with the capture time and the title as it is now', async () => {
            await openEditor( { item: { edits: [ REDACTION ] } } );
            const title = byLabel( 'Screenshot title' );
            title.value = 'Final';
            title.dispatchEvent( new Event( 'change' ) );
            await click( button( 'Export' ) );
            await click( byLabel( 'More export options' ) );
            dialogs.answerNext( 'Cancel' );
            await click( button( 'Original image' ) );
            expect( dialogs.asked ).toEqual( [ [ 'Export the original image?', 'It shows everything you covered.' ] ] );
            await click( byLabel( 'More export options' ) );
            await click( button( 'Original image' ) );
            expect( chrome.downloads.download.mock.calls.map( ( [ { filename } ] ) => filename ) )
                .toEqual( [ '[2026-01-02 09.00.00 AM] Final.png', '[2026-01-02 09.00.00 AM] Final - original.png' ] );
            expect( URL.createObjectURL.mock.calls[ 1 ][ 0 ] ).toBe( ORIGINAL );
        } );
    } );

    describe( 'the capture time in the file name', () => {
        const toggle = () => byLabel( 'Include capture time' );
        const shownTitles = () => [ byLabel( 'Screenshot title' ).value, document.title ];
        const menuNames = () => [ ...byLabel( 'More export options' ).parentElement.querySelectorAll( '.menu button' ) ].map( item => item.firstChild.textContent );

        async function rename( name ) {
            const title = byLabel( 'Screenshot title' );
            title.value = name;
            title.dispatchEvent( new Event( 'change' ) );
            await settle();
        }

        async function exportEveryWay() {
            chrome.downloads.download.mockClear();
            await click( button( 'Export' ) );
            for ( const name of [ 'Edited image', 'Original image' ] ) {
                await click( byLabel( 'More export options' ) );
                await click( button( name ) );
            }
            return chrome.downloads.download.mock.calls.map( ( [ { filename } ] ) => filename );
        }

        it( 'should have a labelled and explained switch right before the page arrows, and none in the export menu', async () => {
            await openEditor();
            const label = toggle().closest( 'label' );
            const note = 'Adds the capture time to the saved file\u2019s name';
            expect( label.nextElementSibling ).toBe( byLabel( 'Newer screenshot' ) );
            expect( byLabel( 'Screenshot title' ).nextElementSibling ).toBe( document.querySelector( '.save-status' ) );
            expect( label.textContent ).toContain( 'Include capture time' );
            expect( [ toggle().getAttribute( 'role' ), toggle().checked, label.title ] ).toEqual( [ 'switch', true, note ] );
            expect( document.getElementById( toggle().getAttribute( 'aria-describedby' ) ).textContent ).toBe( note );
            expect( menuNames() ).toEqual( [ 'Edited image', 'Original image' ] );
        } );

        it( 'should change every saved file name, and never the title', async () => {
            const local = {};
            await openEditor( { local } );
            const titles = [ 'Plans', 'Plans - Infinity Gauntlet' ];
            expect( shownTitles() ).toEqual( titles );

            await click( toggle() );
            expect( [ toggle().checked, local.screenshotIncludeTimestamp, status() ] ).toEqual( [ false, false, 'Saved' ] );
            expect( shownTitles() ).toEqual( titles );
            expect( await exportEveryWay() ).toEqual( [ 'Plans.png', 'Plans.png', 'Plans - original.png' ] );

            await click( toggle() );
            expect( [ toggle().checked, local.screenshotIncludeTimestamp ] ).toEqual( [ true, true ] );
            expect( shownTitles() ).toEqual( titles );
            const time = '[2026-01-02 09.00.00 AM]';
            expect( await exportEveryWay() ).toEqual( [ `${time} Plans.png`, `${time} Plans.png`, `${time} Plans - original.png` ] );
            expect( ( await saved() ).title ).toBe( 'Plans' );
        } );

        it( 'should keep a typed title, and add the time to its file only when on', async () => {
            await openEditor( { local: { screenshotIncludeTimestamp: false } } );
            await rename( 'My own name' );
            expect( toggle().checked ).toBe( false );
            expect( ( await exportEveryWay() )[ 0 ] ).toBe( 'My own name.png' );
            await click( toggle() );
            expect( shownTitles()[ 0 ] ).toBe( 'My own name' );
            expect( ( await exportEveryWay() )[ 0 ] ).toBe( '[2026-01-02 09.00.00 AM] My own name.png' );
            await waitForSave();
            expect( ( await saved() ).title ).toBe( 'My own name' );
        } );

        it( 'should still undo from the keyboard right after it was pressed', async () => {
            await openEditor();
            await drag( { x: 100, y: 100 }, { x: 400, y: 300 } );
            await click( toggle() );
            await press( 'z', { metaKey: true }, toggle() );
            expect( button( 'Reset' ).disabled ).toBe( true );
        } );

        it( 'should follow a change made on the Options tab', async () => {
            const local = {};
            await openEditor( { local } );
            local.screenshotIncludeTimestamp = false;
            const change = { screenshotIncludeTimestamp: { newValue: false } };
            for ( const [ listener ] of chrome.storage.onChanged.addListener.mock.calls ) listener( change, 'local' );
            await settle();
            expect( toggle().checked ).toBe( false );
        } );

        it( 'should keep the old choice and say so when saving it fails', async () => {
            await openEditor();
            chrome.storage.local.set.mockRejectedValueOnce( new Error( 'Full' ) );
            await click( toggle() );
            expect( [ toggle().checked, problem() ] ).toEqual( [ true, 'Couldn\u2019t save it. Full' ] );
        } );
    } );
} );
