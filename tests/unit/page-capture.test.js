const FILE = '../../src/page-capture';

// jsdom has no layout, so each element gets its place on screen from a function that can follow the scrolling.
function place( element, getBox, sizes = {} ) {
    const read = () => {
        const { left = 0, top, width, height } = getBox();
        return { left, top, right: left + width, bottom: top + height, width, height, x: left, y: top };
    };
    element.getBoundingClientRect = read;
    const { width, height } = read();
    const defaults = { offsetWidth: width, offsetHeight: height, clientWidth: width, clientHeight: height };
    for ( const [ name, value ] of Object.entries( { ...defaults, ...sizes } ) ) Object.defineProperty( element, name, { configurable: true, value } );
    return element;
}

function makeScrollable( element ) {
    let top = 0;
    Object.defineProperty( element, 'scrollTop', { configurable: true, get: () => top, set: value => { top = value; } } );
    element.scrollTo = ( { top: value } ) => { top = Math.max( 0, Math.min( value, element.scrollHeight - element.clientHeight ) ); };
    return element;
}

function add( html, parent = document.body ) {
    const holder = document.createElement( 'div' );
    holder.innerHTML = html;
    return parent.appendChild( holder.firstElementChild );
}

describe( 'Capturing a page from inside it', () => {
    let capture;

    beforeEach( () => {
        jest.resetModules();
        delete globalThis.InfinityGauntletPageCapture;
        document.body.innerHTML = '';
        Object.defineProperty( window, 'innerWidth', { configurable: true, value: 1000 } );
        Object.defineProperty( window, 'innerHeight', { configurable: true, value: 800 } );
        Object.defineProperty( document, 'scrollingElement', { configurable: true, value: document.documentElement } );
        document.elementsFromPoint = () => [];
        capture = require( FILE );
    } );

    afterEach( () => {
        capture.restore();
        delete document.scrollingElement;
    } );

    function addList( { parent, left = 200, top = 100, width = 800, height = 700, scrollHeight = 3000 } = {} ) {
        const list = makeScrollable( add( '<div id="list" style="overflow-y: auto"></div>', parent ) );
        place( list, () => ( { left, top, width, height } ), { scrollHeight } );
        return list;
    }

    const addRow = ( list, offset, html = '<p>Row</p>' ) => {
        const row = add( html, list );
        return place( row, () => ( { left: 200, top: 100 + offset - list.scrollTop, width: 800, height: 40 } ) );
    };
    const addPinned = ( list, box, html = '<nav>Pinned</nav>' ) => place( add( html, list ), () => ( { left: 200, ...box } ) );

    describe( 'finding what scrolls', () => {
        it( 'should find a list and where it is, inside its borders', () => {
            place( addList(), () => ( { left: 200, top: 100, width: 802, height: 702 } ), {
                clientLeft: 1, clientTop: 1, clientWidth: 800, clientHeight: 700, scrollHeight: 3000
            } );
            expect( capture.find().hasScroller ).toBe( true );
            expect( capture.readArea() ).toEqual( expect.objectContaining( {
                box: { left: 201, top: 101, right: 1000, bottom: 800 }, contentTop: 101, isWindow: false, isUsable: true, isAtEnd: false, scrollHeight: 3000
            } ) );
        } );

        it( 'should find a list inside open shadow roots', () => {
            const host = place( add( '<x-list></x-list>' ), () => ( { left: 200, top: 100, width: 800, height: 700 } ) );
            addList( { parent: host.attachShadow( { mode: 'open' } ) } );
            capture.find();
            expect( capture.readArea().scrollHeight ).toBe( 3000 );
        } );

        it( 'should leave a small box alone', () => {
            addList( { width: 200, height: 200 } );
            expect( capture.find().hasScroller ).toBe( false );
            expect( capture.readArea() ).toEqual( expect.objectContaining( { isWindow: true, isAtEnd: true, scrollHeight: 800 } ) );
        } );

        it( 'should not trust the place of a scaled list', () => {
            place( addList(), () => ( { left: 200, top: 100, width: 400, height: 350 } ), { offsetWidth: 800, offsetHeight: 700, scrollHeight: 9000 } );
            Object.defineProperty( window, 'innerWidth', { configurable: true, value: 600 } );
            capture.find();
            expect( capture.readArea().isUsable ).toBe( false );
        } );
    } );

    describe( 'a frame that says where it is', () => {
        const box = { left: 240, top: 110, width: 700, height: 600 };
        let frame;

        beforeEach( () => {
            frame = place( add( '<iframe></iframe>' ), () => box );
        } );

        function receive( { data = { type: 'infinity-gauntlet-frame', token: 'secret' }, source = frame.contentWindow, isTrusted = true } = {} ) {
            const event = new MessageEvent( 'message', { data, source } );
            const proxy = new Proxy( event, { get: ( target, name ) => ( name === 'isTrusted' ? isTrusted : target[ name ] ) } );
            for ( const listener of listeners ) listener( proxy );
        }

        let listeners;
        beforeEach( () => {
            listeners = new Set();
            jest.spyOn( window, 'addEventListener' ).mockImplementation( ( type, listener ) => listeners.add( listener ) );
            jest.spyOn( window, 'removeEventListener' ).mockImplementation( ( type, listener ) => listeners.delete( listener ) );
        } );
        afterEach( () => jest.restoreAllMocks() );

        it( 'should be placed by its parent, and stop listening', async () => {
            capture.expectFrame( 'secret' );
            receive( { data: { type: 'infinity-gauntlet-frame', token: 'secret', box: { left: 1, top: 1 } } } );
            const { isFound, box: found } = await capture.readFrame( 'secret' );
            expect( [ isFound, found ] ).toEqual( [ true, { left: 240, top: 110, right: 940, bottom: 710 } ] );
            expect( listeners.size ).toBe( 0 );
        } );

        it.each( [
            [ 'a message made by a script', { isTrusted: false } ],
            [ 'a wrong token', { data: { type: 'infinity-gauntlet-frame', token: 'guess' } } ],
            [ 'another kind of message', { data: { type: 'other', token: 'secret' } } ],
            [ 'no data', { data: null } ],
            [ 'a window that is not a frame of this page', { source: window } ]
        ] )( 'should not be placed by %s', async ( _name, message ) => {
            capture.expectFrame( 'secret' );
            receive( message );
            await expect( capture.readFrame( 'secret' ) ).resolves.toEqual( { isFound: false } );
        } );

        it( 'should keep the first frame that brought the token', async () => {
            const other = place( add( '<iframe></iframe>' ), () => ( { left: 0, top: 0, width: 10, height: 10 } ) );
            capture.expectFrame( 'secret' );
            receive();
            receive( { source: other.contentWindow } );
            expect( ( await capture.readFrame( 'secret' ) ).box.left ).toBe( 240 );
        } );

        it( 'should not trust a scaled frame', async () => {
            Object.defineProperty( frame, 'offsetWidth', { configurable: true, value: 1400 } );
            capture.expectFrame( 'secret' );
            receive();
            await expect( capture.readFrame( 'secret' ) ).resolves.toEqual( { isFound: false } );
        } );
    } );

    describe( 'parts that stay still', () => {
        const isHidden = element => element.style.visibility === 'hidden';

        async function show( y, isFirst = false ) {
            await capture.showPart( { y, isFirst } );
        }

        it( 'should show a sidebar pinned by a script only in the first piece', async () => {
            const list = addList();
            const row = addRow( list, 600 );
            const sidebar = addPinned( list, { top: 100, width: 100, height: 300 } );
            capture.find();
            capture.prepare();
            await show( 0, true );
            expect( isHidden( sidebar ) ).toBe( false );
            await show( 350 );
            expect( [ isHidden( sidebar ), isHidden( row ) ] ).toEqual( [ true, false ] );
        } );

        it( 'should show a wide bar along the bottom only at the end', async () => {
            const list = addList();
            const bar = addPinned( list, { top: 750, width: 800, height: 50 } );
            capture.find();
            capture.prepare();
            await show( 0, true );
            expect( isHidden( bar ) ).toBe( true );
            await show( 350 );
            expect( isHidden( bar ) ).toBe( true );
            expect( capture.showEnd() ).toEqual( { height: 50 } );
            expect( isHidden( bar ) ).toBe( false );
        } );

        it( 'should keep a large surface that the content is drawn on, and hide small parts of it', async () => {
            const list = addList();
            const surface = addPinned( list, { top: 100, width: 800, height: 700 }, '<canvas></canvas>' );
            capture.find();
            capture.prepare();
            await show( 350 );
            expect( isHidden( surface ) ).toBe( false );
        } );

        it( 'should not take anything for pinned when the list did not move', async () => {
            const list = addList();
            const row = addRow( list, 100 );
            list.scrollTo = () => {};
            capture.find();
            capture.prepare();
            await show( 350 );
            expect( isHidden( row ) ).toBe( false );
        } );

        it( 'should also hide a child that sets its own visibility', async () => {
            const list = addList();
            const sidebar = addPinned( list, { top: 100, width: 100, height: 300 }, '<nav><b style="visibility: visible">Pinned</b></nav>' );
            capture.find();
            capture.prepare();
            await show( 350 );
            expect( isHidden( sidebar.firstElementChild ) ).toBe( true );
            capture.restore();
            expect( sidebar.outerHTML ).toBe( '<nav><b style="visibility: visible">Pinned</b></nav>' );
        } );

        it( 'should let a sticky header scroll away with the list', async () => {
            const list = addList();
            const header = place( add( '<header style="position: sticky; top: 0">Name</header>', list ), () => ( { left: 200, top: 100, width: 800, height: 40 } ) );
            capture.find();
            capture.prepare();
            await show( 0, true );
            expect( [ header.style.position, header.style.top ] ).toEqual( [ 'relative', 'auto' ] );
        } );

        it( 'should hide a button over the list after the first piece, but nothing beside or under it', async () => {
            const list = addList();
            const button = place( add( '<button style="position: fixed">Chat</button>' ), () => ( { left: 900, top: 700, width: 60, height: 60 } ) );
            const beside = place( add( '<nav style="position: fixed">Menu</nav>' ), () => ( { left: 0, top: 100, width: 200, height: 700 } ) );
            const under = place( add( '<div style="position: absolute">Back</div>' ), () => ( { left: 300, top: 200, width: 60, height: 60 } ) );
            document.elementsFromPoint = x => ( x > 800 ? [ button, list ] : [ list, under ] );
            capture.find();
            capture.prepare();
            capture.hideCovering( { isFirst: true } );
            expect( isHidden( button ) ).toBe( false );
            capture.hideCovering( { isFirst: false } );
            expect( [ button, beside, under ].map( isHidden ) ).toEqual( [ true, false, false ] );
        } );
    } );

    describe( 'a page that scrolls as a whole', () => {
        function addFixed( html, box ) {
            return place( add( html ), () => box );
        }

        beforeEach( () => {
            const page = makeScrollable( document.documentElement );
            for ( const [ name, value ] of [ [ 'scrollHeight', 3000 ], [ 'clientHeight', 800 ] ] ) Object.defineProperty( page, name, { configurable: true, value } );
            window.scrollTo = ( { top } ) => { page.scrollTop = Math.max( 0, Math.min( top, 2200 ) ); };
            capture.find();
            capture.prepare();
        } );

        afterEach( () => {
            capture.restore();
            for ( const name of [ 'scrollHeight', 'clientHeight', 'scrollTop', 'scrollTo' ] ) delete document.documentElement[ name ];
        } );

        it( 'should keep a wide bar at the top for the first piece only', async () => {
            const bar = addFixed( '<header style="position: fixed">Bar</header>', { top: 0, width: 1000, height: 50 } );
            await capture.showPart( { y: 0, isFirst: true } );
            expect( [ bar.style.position, bar.style.visibility ] ).toEqual( [ 'fixed', '' ] );
            await capture.showPart( { y: 400, isFirst: false } );
            expect( bar.style.visibility ).toBe( 'hidden' );
        } );

        it( 'should let a fixed sidebar stay at the start of the page', async () => {
            const sidebar = addFixed( '<nav style="position: fixed; inset: 50px auto 0 0">Menu</nav>', { top: 50, width: 200, height: 750 } );
            await capture.showPart( { y: 0, isFirst: true } );
            expect( [ sidebar.style.position, sidebar.style.top, sidebar.style.height ] ).toEqual( [ 'absolute', '50px', '750px' ] );
        } );

        it( 'should hide a part that becomes fixed later', async () => {
            await capture.showPart( { y: 0, isFirst: true } );
            const late = addFixed( '<nav style="position: fixed">Late</nav>', { top: 100, width: 200, height: 300 } );
            await capture.showPart( { y: 400, isFirst: false } );
            expect( late.style.visibility ).toBe( 'hidden' );
        } );
    } );

    describe( 'putting the page back', () => {
        async function change() {
            const list = addList();
            const sidebar = addPinned( list, { top: 100, width: 100, height: 300 }, '<nav style="margin:0 auto;visibility:inherit">Pinned</nav>' );
            const plain = addPinned( list, { top: 100, left: 400, width: 100, height: 300 } );
            list.scrollTo( { top: 120 } );
            const before = [ document.documentElement.innerHTML, list.scrollTop ];
            capture.find();
            capture.prepare();
            await capture.showPart( { y: 350, isFirst: false } );
            expect( plain.style.visibility ).toBe( 'hidden' );
            return { list, sidebar, plain, before };
        }

        it( 'should restore styles exactly as written, scroll positions and nothing else, also when asked twice', async () => {
            const { list, before } = await change();
            capture.restore();
            capture.restore();
            expect( [ document.documentElement.innerHTML, list.scrollTop ] ).toEqual( before );
        } );

        it( 'should keep what the page changed in the meantime', async () => {
            const { sidebar, plain } = await change();
            sidebar.style.setProperty( 'color', 'red' );
            plain.style.setProperty( 'visibility', 'collapse' );
            capture.restore();
            expect( [ sidebar.style.color, sidebar.style.visibility, plain.style.visibility ] ).toEqual( [ 'red', 'inherit', 'collapse' ] );
        } );

        it( 'should be done by the next copy when this one could not', async () => {
            const { list, before } = await change();
            jest.resetModules();
            capture = require( FILE );
            expect( [ document.documentElement.innerHTML, list.scrollTop ] ).toEqual( before );
        } );
    } );
} );
