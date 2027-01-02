const { BODY, createExtension, settle } = require( '../helpers/main-page' );
const { installCanvas } = require( '../helpers/canvas' );
const { getHiddenFocusable } = require( '../helpers/hidden-focus' );
const { autoAnswerDialogs } = require( '../helpers/dialog' );

const minutes = count => count * 60000;
const allow = ( entry, remainingMs ) => (
    { key: `entry:${entry}`, entry, expiresAt: Date.now() + remainingMs, durationMs: minutes( 15 ) }
);

describe( 'Main page', () => {
    let extension;
    let addedListeners;

    async function openMainPage( { hash = '', before = () => { }, ...saved } = {} ) {
        history.replaceState( null, '', `/${hash}` );
        extension = createExtension( saved );
        document.body.innerHTML = BODY;
        await jest.isolateModulesAsync( async () => {
            await before( require( '../../src/screenshot-store' ), require( '../../src/tools/registry' ).TOOLS );
            await require( '../../src/main' ).ready;
        } );
        await settle();
    }

    async function follow( hash ) {
        location.hash = hash;
        await settle();
    }

    async function click( element ) {
        element.focus();
        element.click();
        await settle();
    }

    async function change( input, value ) {
        if ( input.type === 'checkbox' || input.type === 'radio' ) {
            input.focus();
            input.click();
        } else {
            input.value = value;
            input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
        }
        await settle();
    }

    const heading = () => document.querySelector( 'h1' ).textContent;
    const named = name => document.querySelector( `[aria-label="${name}"]` );
    const byText = ( selector, text ) => [ ...document.querySelectorAll( selector ) ]
        .find( element => element.textContent.includes( text ) );
    const rowsOf = name => [ ...named( name ).children ];
    const menuNames = () => [ ...document.querySelectorAll( '#menu a' ) ].map( link => link.textContent );
    const problem = () => [ ...document.querySelectorAll( '[role="alert"]:not([hidden])' ) ]
        .map( element => element.textContent ).join();
    const sent = type => chrome.runtime.sendMessage.mock.calls
        .map( ( [ message ] ) => message ).filter( message => message.type === type );

    beforeEach( () => {
        addedListeners = [];
        for ( const target of [ window, document ] ) {
            const add = target.addEventListener.bind( target );
            jest.spyOn( target, 'addEventListener' ).mockImplementation( ( type, listener, options ) => {
                addedListeners.push( [ target, type, listener ] );
                add( type, listener, options );
            } );
        }
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        installCanvas();
        window.scrollTo = jest.fn();
        URL.createObjectURL = jest.fn( () => 'blob:picture' );
        URL.revokeObjectURL = jest.fn();
    } );

    afterEach( () => expect( getHiddenFocusable() ).toEqual( [] ) );

    afterEach( () => {
        jest.useRealTimers();
        for ( const [ target, type, listener ] of addedListeners ) target.removeEventListener( type, listener );
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    describe( 'which page opens', () => {
        it( 'should open Overview the first time', async () => {
            await openMainPage();
            expect( [ heading(), location.hash ] ).toEqual( [ 'Overview', '#/overview' ] );
        } );

        it( 'should open the page used last on this device', async () => {
            await openMainPage( { local: { lastPage: 'youtube' } } );
            expect( [ heading(), location.hash ] ).toEqual( [ 'Video', '#/youtube' ] );
        } );

        it( 'should open Overview when the last page no longer exists', async () => {
            await openMainPage( { local: { lastPage: 'notes' } } );
            expect( heading() ).toBe( 'Overview' );
        } );

        it( 'should follow a direct link over the last page, and remember it on this device only', async () => {
            await openMainPage( { hash: '#/blocking', local: { lastPage: 'youtube' } } );
            expect( heading() ).toBe( 'Blocking' );
            expect( extension.state.local.lastPage ).toBe( 'blocking' );
            expect( extension.state.synced ).not.toHaveProperty( 'lastPage' );
        } );

        it( 'should open Overview for a direct link to a page that does not exist', async () => {
            await openMainPage( { hash: '#/notes', local: { lastPage: 'youtube' } } );
            expect( [ heading(), location.hash ] ).toEqual( [ 'Overview', '#/overview' ] );
        } );

        it( 'should still open when the last page cannot be read', async () => {
            await openMainPage( { before: () => chrome.storage.local.get.mockRejectedValue( new Error( 'No storage' ) ) } );
            expect( heading() ).toBe( 'Overview' );
        } );

        it( 'should move to the new page, its title and its heading', async () => {
            await openMainPage();
            await follow( '#/general' );
            expect( [ heading(), document.title ] ).toEqual( [ 'General', 'General - The Infinity Gauntlet' ] );
            expect( document.activeElement ).toBe( document.querySelector( 'h1' ) );
            expect( document.querySelector( '#menu [aria-current]' ).textContent ).toBe( 'General' );
        } );

        it( 'should explain a page that cannot load, and offer another try', async () => {
            await openMainPage();
            chrome.storage.sync.get.mockRejectedValueOnce( new Error( 'Storage unavailable' ) );
            await follow( '#/youtube' );
            expect( problem() ).toContain( 'Storage unavailable' );
            await click( byText( 'button', 'Try again' ) );
            expect( named( 'Hide Shorts on the Home page' ) ).not.toBeNull();
        } );
    } );

    describe( 'layout', () => {
        const sectionTitles = () => [ ...document.querySelectorAll( '#page h2' ) ].map( title => title.textContent );
        const columnClasses = () => [ ...document.querySelectorAll( '#page .col' ) ].map( column => column.className );

        it.each( [
            [ 'overview', [ 'Allowed right now', 'Tools', 'Recent screenshots' ] ],
            [ 'blocking', [ 'Blocked sites', 'Earning groups', 'Getting past a block' ] ],
            [ 'appearance', [ 'All sites', 'Overrides' ] ],
            [ 'screenshots/options', [ 'New screenshots', 'Exported files' ] ],
            [ 'youtube', [ 'Mini player', 'YouTube Shorts' ] ],
            [ 'general', [ 'Popup', 'Keyboard shortcuts' ] ]
        ] )( 'should show the sections of %s in one centred column', async ( address, titles ) => {
            await openMainPage( { hash: `#/${address}` } );
            expect( sectionTitles() ).toEqual( titles );
            expect( new Set( columnClasses() ) ).toEqual( new Set( [ 'col' ] ) );
        } );

        it( 'should keep the library in the same column as its options', async () => {
            await openMainPage( { hash: '#/screenshots' } );
            expect( new Set( columnClasses() ) ).toEqual( new Set( [ 'col' ] ) );
            await follow( '#/screenshots/options' );
            expect( new Set( columnClasses() ) ).toEqual( new Set( [ 'col' ] ) );
        } );

        it( 'should give the whole of a site name cut short on hover, and no tooltip to one that fits', async () => {
            const hostname = `${'a-very-long-name.'.repeat( 8 )}example.com`;
            await openMainPage( { hash: '#/appearance', synced: { [ `darkModeSite:${hostname}` ]: 'on' } } );
            const name = byText( 'h3', hostname );
            name.dispatchEvent( new Event( 'pointerenter' ) );
            expect( name.hasAttribute( 'title' ) ).toBe( false );
            Object.defineProperties( name, { scrollWidth: { value: 900 }, clientWidth: { value: 300 } } );
            name.dispatchEvent( new Event( 'pointerenter' ) );
            expect( name.title ).toBe( hostname );
        } );
    } );

    describe( 'sidebar', () => {
        const toggle = () => document.getElementById( 'sidebar-toggle' );
        const isCollapsed = () => document.querySelector( '.app' ).classList.contains( 'is-collapsed' );
        const linkTitles = () => [ ...document.querySelectorAll( '#menu a' ) ].map( link => link.title );

        it( 'should be named The Infinity Gauntlet, once', async () => {
            await openMainPage();
            expect( document.querySelector( '.brand' ).textContent ).toBe( 'The Infinity Gauntlet' );
            expect( document.title ).toBe( 'Overview - The Infinity Gauntlet' );
        } );

        it( 'should collapse to icons, remember it on this device, and expand again', async () => {
            await openMainPage();
            expect( [ isCollapsed(), toggle().textContent, linkTitles()[ 0 ] ] ).toEqual( [ false, 'Collapse sidebar', '' ] );

            await click( toggle() );
            expect( [ isCollapsed(), toggle().textContent, toggle().title ] ).toEqual( [ true, 'Expand sidebar', 'Expand sidebar' ] );
            expect( linkTitles() ).toEqual( [ 'Overview', 'Blocking', 'Appearance', 'Screenshots', 'Video', 'General' ] );
            expect( menuNames()[ 0 ] ).toBe( 'Overview' );
            expect( document.activeElement ).toBe( toggle() );
            expect( extension.state.local.isSidebarCollapsed ).toBe( true );
            expect( extension.state.synced ).not.toHaveProperty( 'isSidebarCollapsed' );

            await click( toggle() );
            expect( [ isCollapsed(), toggle().textContent, toggle().hasAttribute( 'title' ) ] ).toEqual( [ false, 'Collapse sidebar', false ] );
            expect( extension.state.local.isSidebarCollapsed ).toBe( false );
        } );

        it( 'should open collapsed when it was left collapsed', async () => {
            await openMainPage( { hash: '#/youtube', local: { isSidebarCollapsed: true } } );
            expect( [ isCollapsed(), toggle().textContent ] ).toEqual( [ true, 'Expand sidebar' ] );
            expect( document.querySelector( '#menu [aria-current]' ).title ).toBe( 'Video' );
        } );

        it( 'should open over the page under the pointer only while collapsed, without flickering', async () => {
            await openMainPage( { local: { isSidebarCollapsed: true } } );
            jest.useFakeTimers( { doNotFake: [ 'queueMicrotask' ] } );
            const isPeeking = () => document.querySelector( '.app' ).classList.contains( 'is-peeking' );
            const hover = type => document.querySelector( '.side' ).dispatchEvent( new MouseEvent( type ) );

            hover( 'mouseenter' );
            jest.advanceTimersByTime( 100 );
            hover( 'mouseleave' );
            jest.advanceTimersByTime( 500 );
            expect( isPeeking() ).toBe( false );

            hover( 'mouseenter' );
            jest.advanceTimersByTime( 150 );
            expect( [ isPeeking(), isCollapsed() ] ).toEqual( [ true, true ] );
            hover( 'mouseleave' );
            jest.advanceTimersByTime( 100 );
            hover( 'mouseenter' );
            jest.advanceTimersByTime( 500 );
            expect( isPeeking() ).toBe( true );
            hover( 'mouseleave' );
            jest.advanceTimersByTime( 250 );
            expect( isPeeking() ).toBe( false );

            hover( 'mouseenter' );
            jest.advanceTimersByTime( 150 );
            toggle().click();
            expect( [ isPeeking(), isCollapsed() ] ).toEqual( [ false, false ] );
            hover( 'mouseleave' );
            hover( 'mouseenter' );
            jest.advanceTimersByTime( 500 );
            expect( isPeeking() ).toBe( false );
        } );

        it( 'should still collapse when the choice cannot be saved', async () => {
            await openMainPage();
            chrome.storage.local.set.mockRejectedValue( new Error( 'Quota reached' ) );
            await click( toggle() );
            expect( isCollapsed() ).toBe( true );
            expect( console.error ).toHaveBeenCalledWith( expect.stringContaining( 'sidebar' ), expect.any( Error ) );
        } );
    } );

    describe( 'menu and switches', () => {
        it( 'should list the tools in the chosen order and mark the ones that are off', async () => {
            await openMainPage( { synced: { toolOrder: [ 'youtube' ], 'toolEnabled:appearance': false } } );
            expect( menuNames() ).toEqual( [
                'Overview', 'Video', 'Blocking', 'AppearanceOff', 'Screenshots', 'General'
            ] );
        } );

        it( 'should switch a tool from its own page', async () => {
            await openMainPage( { hash: '#/youtube' } );
            await change( named( 'Video' ) );
            expect( extension.state.synced[ 'toolEnabled:youtube' ] ).toBe( false );
            expect( document.querySelector( '.phead .on' ).textContent ).toBe( 'Off' );
            expect( document.querySelector( '.phead .stone' ).classList ).toContain( 'is-off' );
            expect( menuNames() ).toContain( 'VideoOff' );
        } );

        it( 'should put the switch back when it cannot be saved', async () => {
            await openMainPage( { hash: '#/youtube' } );
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Quota reached' ) );
            await change( named( 'Video' ) );
            expect( named( 'Video' ).checked ).toBe( true );
            expect( problem() ).toContain( 'Quota reached' );
        } );
    } );

    describe( 'Overview', () => {
        it( 'should say when nothing is allowed, and when Blocking is off', async () => {
            await openMainPage();
            expect( named( 'Allowed right now' ).textContent ).toBe( 'Nothing. Every block is in place.' );
            extension.write( extension.state.synced, 'sync', { 'toolEnabled:blocking': false } );
            await settle();
            expect( named( 'Allowed right now' ).textContent ).toBe( 'Blocking is off, so every site is open.' );
        } );

        it( 'should count down each allowance and end it', async () => {
            await openMainPage( {
                allowances: [ allow( 'reddit.com', 522000 ) ]
            } );
            expect( named( 'Allowed right now' ).textContent ).toContain( 'reddit.comBlocked again in 8:42' );
            await click( named( 'End access to reddit.com now' ) );
            expect( sent( 'endBypass' ) ).toEqual( [ { type: 'endBypass', key: 'entry:reddit.com' } ] );
            expect( named( 'Allowed right now' ).textContent ).toBe( 'Nothing. Every block is in place.' );
        } );

        it( 'should end access when the time runs out', async () => {
            await openMainPage( { allowances: [ allow( 'x.com', -1 ) ] } );
            expect( sent( 'endBypass' ) ).toHaveLength( 1 );
            expect( named( 'Allowed right now' ).textContent ).toContain( 'Nothing.' );
        } );

        it( 'should describe each tool, and only say Off for one that is off', async () => {
            await openMainPage( {
                synced: {
                    blockedUrls: [ 'a.com', 'b.com', 'page:https://c.com/x' ],
                    darkModeScheduleEnabled: true,
                    'darkModeSite:github.com': 'off',
                    'toolEnabled:youtube': false
                },
                before: store => store.createScreenshotLibraryItem( { title: 'Map', originalBlob: new Blob( [ 'x' ] ) } )
            } );
            expect( rowsOf( 'Tools' ).map( row => row.querySelector( '.row-details' ).textContent ) ).toEqual( [
                '2 sites and 1 page blocked',
                'Scheduled 7 PM to 7 AM \u00b7 1 override',
                '1 saved, less than 1 MB on this computer',
                'Off'
            ] );
        } );

        it( 'should keep the focus on a switch after using it', async () => {
            await openMainPage();
            await change( named( 'Video' ) );
            expect( document.activeElement ).toBe( named( 'Video' ) );
        } );

        it( 'should show the three newest screenshots, linked to the editor', async () => {
            await openMainPage( {
                before: async store => {
                    for ( const day of [ 1, 4, 2, 3 ] ) {
                        await store.createScreenshotLibraryItem( {
                            id: `shot-${day}`, title: `<b>Day ${day}</b>`, originalBlob: new Blob( [ 'x' ] ), createdAt: Date.UTC( 2026, 0, day )
                        } );
                    }
                }
            } );
            const shots = [ ...document.querySelectorAll( '.shot' ) ];
            expect( shots.map( shot => shot.querySelector( 'b' ).textContent ) ).toEqual( [ '<b>Day 4</b>', '<b>Day 3</b>', '<b>Day 2</b>' ] );
            expect( shots[ 0 ].getAttribute( 'href' ) ).toBe( 'chrome-extension://test/src/screenshot-review.html?id=shot-4' );
            expect( byText( 'main a', 'Open library' ).getAttribute( 'href' ) ).toBe( '#/screenshots' );
        } );
    } );

    describe( 'Blocking', () => {
        const titles = () => rowsOf( 'Blocked sites' ).map( row => row.querySelector( 'h3' )?.textContent );
        const tags = () => rowsOf( 'Blocked sites' ).map( row => row.querySelector( '.tag' )?.textContent );

        async function add( address, scope = 'site' ) {
            if ( !document.getElementById( 'site-address' ) ) await click( byText( 'button', 'Add site' ) );
            document.getElementById( 'site-address' ).value = address;
            document.getElementById( 'block-scope' ).value = scope;
            document.querySelector( 'form' ).dispatchEvent( new Event( 'submit', { cancelable: true, bubbles: true } ) );
            await settle();
        }

        it( 'should show entries of every kind with the newest first', async () => {
            await openMainPage( {
                hash: '#/blocking',
                synced: { blockedUrls: [ 'reddit', 'x.com', 'youtube.com/shorts', 'page:https://en.wikipedia.org/wiki/Gauntlet' ] }
            } );
            expect( titles() ).toEqual( [ 'en.wikipedia.org/wiki/Gauntlet', 'youtube.com/shorts', 'x.com', 'reddit' ] );
            expect( tags() ).toEqual( [ 'One page', 'One section', 'Whole site', 'Whole site' ] );
        } );

        it.each( [
            [ 'https://www.reddit.com/r/all', 'site', 'reddit.com' ],
            [ 'youtube.com/shorts/', 'section', 'youtube.com/shorts' ],
            [ 'example.com', 'section', 'example.com' ],
            [ 'example.com/news?id=2', 'page', 'page:http://example.com/news?id=2' ],
            [ 'localhost:3000', 'site', 'localhost:3000' ]
        ] )( 'should turn %s with "%s" into the entry %s', async ( address, scope, entry ) => {
            await openMainPage( { hash: '#/blocking' } );
            await add( address, scope );
            expect( extension.state.synced.blockedUrls ).toEqual( [ entry ] );
            expect( document.getElementById( 'site-address' ) ).toBeNull();
        } );

        it.each( [ '', 'reddit', 'two words.com', 'ftp://example.com', 'chrome://settings' ] )(
            'should refuse "%s" and keep what was typed', async address => {
                await openMainPage( { hash: '#/blocking' } );
                await add( address );
                expect( problem() ).toBe( 'Enter an address such as example.com.' );
                expect( document.getElementById( 'site-address' ).getAttribute( 'aria-invalid' ) ).toBe( 'true' );
                expect( sent( 'addUrl' ) ).toEqual( [] );
            }
        );

        it( 'should say when a site is already blocked', async () => {
            await openMainPage( { hash: '#/blocking', synced: { blockedUrls: [ 'X.com' ] } } );
            await add( 'https://x.com/home' );
            expect( problem() ).toBe( 'x.com is already blocked.' );
        } );

        it( 'should show an allowance on the entries it opens, and end it there', async () => {
            await openMainPage( {
                hash: '#/blocking',
                synced: { blockedUrls: [ 'reddit.com', 'x.com' ] },
                allowances: [ allow( 'reddit.com', 522000 ) ]
            } );
            const [ x, reddit ] = rowsOf( 'Blocked sites' );
            expect( reddit.textContent ).toContain( 'Allowed for 8:42 more' );
            expect( x.textContent ).not.toContain( 'Allowed' );

            await click( named( 'End access to reddit.com now' ) );
            expect( named( 'Blocked sites' ).textContent ).not.toContain( 'Allowed' );
        } );

        describe( 'the new site card', () => {
            const addSite = () => byText( '.shead button', 'Add site' );
            const address = () => document.getElementById( 'site-address' );
            const typeAddress = value => {
                address().value = value;
                address().dispatchEvent( new Event( 'input', { bubbles: true } ) );
            };
            let dialogs;

            beforeEach( () => {
                dialogs = autoAnswerDialogs();
            } );

            afterEach( () => dialogs.stop() );

            it( 'should offer + Add site in the heading, with no form and no blank box while nothing is blocked', async () => {
                await openMainPage( { hash: '#/blocking' } );
                const section = named( 'Blocked sites' ).closest( 'section' );
                expect( [ addSite().className, addSite().querySelector( '.icon' ).dataset.icon ] ).toEqual( [ 'btn add-item', 'plus' ] );
                expect( section.querySelector( 'form' ) ).toBeNull();
                expect( rowsOf( 'Blocked sites' ).map( row => row.textContent ) ).toEqual( [ 'Nothing is blocked yet.' ] );
            } );

            it( 'should open a card at the top of the list with the address focused', async () => {
                await openMainPage( { hash: '#/blocking', synced: { blockedUrls: [ 'x.com', 'reddit.com' ] } } );
                await click( addSite() );
                const [ first, ...others ] = rowsOf( 'Blocked sites' );
                expect( first.querySelector( 'form' ).getAttribute( 'aria-label' ) ).toBe( 'New blocked site' );
                expect( others.map( row => row.querySelector( 'h3' ).textContent ) ).toEqual( [ 'reddit.com', 'x.com' ] );
                expect( document.activeElement ).toBe( address() );
                expect( document.getElementById( 'block-scope' ).value ).toBe( 'site' );
                expect( [ ...first.querySelectorAll( 'button' ) ].map( button => button.getAttribute( 'aria-label' ) || button.textContent ) )
                    .toEqual( [ 'Close new site', 'Add' ] );
            } );

            it.each( [
                [ 'closed', () => click( named( 'Close new site' ) ) ],
                [ 'closed with Escape', () => address().dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Escape', bubbles: true } ) ) ],
                [ 'left for an entry', () => click( named( 'Edit x.com' ) ) ]
            ] )( 'should let an untouched card go when %s, without asking', async ( _, leave ) => {
                await openMainPage( { hash: '#/blocking', synced: { blockedUrls: [ 'x.com' ] } } );
                await click( addSite() );
                document.getElementById( 'block-scope' ).value = 'page';
                await leave();
                await settle();
                expect( address() ).toBeNull();
                expect( dialogs.asked ).toEqual( [] );
                expect( rowsOf( 'Blocked sites' ) ).toHaveLength( 1 );
                expect( sent( 'addUrl' ) ).toEqual( [] );
            } );

            it( 'should go back to the empty state when an untouched card closes on an empty list', async () => {
                await openMainPage( { hash: '#/blocking' } );
                await click( addSite() );
                expect( rowsOf( 'Blocked sites' ) ).toHaveLength( 1 );
                await click( named( 'Close new site' ) );
                expect( rowsOf( 'Blocked sites' ).map( row => row.textContent ) ).toEqual( [ 'Nothing is blocked yet.' ] );
                expect( document.activeElement ).toBe( addSite() );
            } );

            it( 'should ask before closing a card with an address typed, and do what was picked', async () => {
                await openMainPage( { hash: '#/blocking' } );
                await click( addSite() );
                typeAddress( 'example.com' );

                dialogs.answerNext( 'Cancel' );
                await click( named( 'Close new site' ) );
                expect( dialogs.asked ).toEqual( [ [ 'Unsaved changes', '\u201cexample.com\u201d isn\u2019t blocked yet.' ] ] );
                expect( address().value ).toBe( 'example.com' );

                dialogs.answerNext( 'Discard' );
                await click( named( 'Close new site' ) );
                expect( address() ).toBeNull();
                expect( sent( 'addUrl' ) ).toEqual( [] );

                await click( addSite() );
                expect( address().value ).toBe( '' );
                typeAddress( 'example.com' );
                await click( named( 'Close new site' ) );
                expect( extension.state.synced.blockedUrls ).toEqual( [ 'example.com' ] );
                expect( address() ).toBeNull();
            } );

            it( 'should keep the card open, with the problem, when Add in the question finds the address wrong', async () => {
                await openMainPage( { hash: '#/blocking', synced: { blockedUrls: [ 'x.com' ] } } );
                await click( addSite() );
                typeAddress( 'two words' );
                await click( named( 'Edit x.com' ) );
                expect( address().value ).toBe( 'two words' );
                expect( address().getAttribute( 'aria-invalid' ) ).toBe( 'true' );
                expect( problem() ).toBe( 'Enter an address such as example.com.' );
                expect( named( 'Edit x.com' ).tagName ).toBe( 'BUTTON' );
            } );

            it( 'should put the focus back on + Add site after adding', async () => {
                await openMainPage( { hash: '#/blocking' } );
                await add( 'example.com' );
                expect( document.activeElement ).toBe( addSite() );
                expect( titles() ).toEqual( [ 'example.com' ] );
            } );
        } );

        it( 'should follow a change made in the popup', async () => {
            await openMainPage( { hash: '#/blocking' } );
            extension.write( extension.state.synced, 'sync', { blockedUrls: [ 'x.com' ] } );
            await settle();
            expect( titles() ).toEqual( [ 'x.com' ] );
        } );
    } );

    describe( 'Appearance', () => {
        const pillOf = name => [ ...named( name ).querySelectorAll( 'button' ) ];
        const pressed = name => named( name ).querySelector( '[aria-pressed="true"]' ).textContent;
        const press = ( name, label ) => click( pillOf( name ).find( button => button.textContent === label ) );
        const areTimesShown = () => !document.querySelector( '.time-range' ).hidden;
        const overrides = () => rowsOf( 'Overrides' ).map( row => row.querySelector( 'h3' )?.textContent ?? row.textContent );

        it.each( [
            [ {}, 'Light' ],
            [ { alwaysDarkMode: true, darkModeScheduleEnabled: true }, 'Dark' ],
            [ { darkModeScheduleEnabled: true }, 'Scheduled' ]
        ] )( 'should read the saved switches %j as the Default "%s"', async ( synced, label ) => {
            await openMainPage( { hash: '#/appearance', synced } );
            expect( pillOf( 'Default for all sites' ).map( button => button.textContent ) ).toEqual( [ 'Light', 'Dark', 'Scheduled' ] );
            expect( pressed( 'Default for all sites' ) ).toBe( label );
            expect( areTimesShown() ).toBe( label === 'Scheduled' );
        } );

        it( 'should show the hours on the Default row itself, before its pill', async () => {
            await openMainPage( { hash: '#/appearance', synced: { darkModeScheduleEnabled: true, darkModeStartTime: '09:00', darkModeEndTime: '18:00' } } );
            const row = document.querySelector( '.choice-row' );
            expect( [ ...row.children ].map( part => part.className ) ).toEqual( [ 'row-text', 'time-range', 'seg filled' ] );
            expect( row.querySelector( '.row-name' ).textContent ).toBe( 'Default' );
            expect( [ 'dark-mode-start', 'dark-mode-end' ].map( id => document.getElementById( id ).value ) ).toEqual( [ '09:00', '18:00' ] );
        } );

        it( 'should save a choice at once, keep the hours and keep the focus on the pill', async () => {
            await openMainPage( { hash: '#/appearance', synced: { alwaysDarkMode: true, darkModeStartTime: '20:30' } } );
            await press( 'Default for all sites', 'Scheduled' );
            expect( extension.state.synced ).toMatchObject( {
                alwaysDarkMode: false, darkModeScheduleEnabled: true, darkModeStartTime: '20:30'
            } );
            expect( document.activeElement.textContent ).toBe( 'Scheduled' );
            expect( areTimesShown() ).toBe( true );

            await change( document.getElementById( 'dark-mode-end' ), '06:15' );
            expect( extension.state.synced.darkModeEndTime ).toBe( '06:15' );

            await press( 'Default for all sites', 'Light' );
            expect( extension.state.synced ).toMatchObject( { alwaysDarkMode: false, darkModeScheduleEnabled: false, darkModeEndTime: '06:15' } );
            expect( areTimesShown() ).toBe( false );
        } );

        it( 'should put back an empty time instead of saving it', async () => {
            await openMainPage( { hash: '#/appearance', synced: { darkModeScheduleEnabled: true } } );
            await change( document.getElementById( 'dark-mode-start' ), '' );
            expect( document.getElementById( 'dark-mode-start' ).value ).toBe( '19:00' );
            expect( chrome.storage.sync.set ).not.toHaveBeenCalled();
        } );

        it( 'should refuse a schedule that ends when it starts', async () => {
            await openMainPage( { hash: '#/appearance', synced: { darkModeScheduleEnabled: true } } );
            await change( document.getElementById( 'dark-mode-end' ), '19:00' );
            expect( document.getElementById( 'dark-mode-end' ).value ).toBe( '07:00' );
            expect( chrome.storage.sync.set ).not.toHaveBeenCalled();
            expect( problem() ).toContain( 'Pick an end time that differs from the start, or choose Dark.' );
        } );

        it( 'should go back to the saved choice when saving fails', async () => {
            await openMainPage( { hash: '#/appearance' } );
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Quota reached' ) );
            await press( 'Default for all sites', 'Dark' );
            expect( pressed( 'Default for all sites' ) ).toBe( 'Light' );
            expect( problem() ).toContain( 'Quota reached' );
        } );

        it( 'should follow a Default changed in the popup or on another device', async () => {
            await openMainPage( { hash: '#/appearance' } );
            extension.write( extension.state.synced, 'sync', { darkModeScheduleEnabled: true } );
            await settle();
            expect( pressed( 'Default for all sites' ) ).toBe( 'Scheduled' );
            expect( areTimesShown() ).toBe( true );
        } );

        it( 'should list overrides with Light and Dark, change one, and hand a removed one back to the Default', async () => {
            await openMainPage( {
                hash: '#/appearance',
                synced: { 'darkModeSite:github.com': 'off', 'darkModeSite:en.wikipedia.org': 'on', 'darkModeSite:file:': 'on' }
            } );
            expect( overrides() ).toEqual( [ 'en.wikipedia.org', 'github.com', 'Local files' ] );
            expect( pillOf( 'Dark mode on github.com' ).map( button => button.textContent ) ).toEqual( [ 'Light', 'Dark' ] );
            expect( pressed( 'Dark mode on github.com' ) ).toBe( 'Light' );

            await press( 'Dark mode on github.com', 'Dark' );
            expect( extension.state.synced[ 'darkModeSite:github.com' ] ).toBe( 'on' );
            expect( document.activeElement.textContent ).toBe( 'Dark' );

            await click( named( 'Remove github.com' ) );
            expect( extension.state.synced ).not.toHaveProperty( 'darkModeSite:github.com' );
            expect( overrides() ).toEqual( [ 'en.wikipedia.org', 'Local files' ] );
            expect( document.activeElement ).toBe( named( 'Add override' ) );
        } );

        it( 'should keep an override whatever the Default is', async () => {
            await openMainPage( { hash: '#/appearance', synced: { 'darkModeSite:github.com': 'off' } } );
            await press( 'Default for all sites', 'Dark' );
            await press( 'Default for all sites', 'Scheduled' );
            expect( extension.state.synced[ 'darkModeSite:github.com' ] ).toBe( 'off' );
            expect( pressed( 'Dark mode on github.com' ) ).toBe( 'Light' );
        } );

        it( 'should show one muted row when there are no overrides', async () => {
            await openMainPage( { hash: '#/appearance' } );
            const rows = rowsOf( 'Overrides' );
            expect( rows.map( row => [ row.textContent, row.firstElementChild.className ] ) ).toEqual( [ [ 'No overrides', 'muted' ] ] );
        } );

        it( 'should add an override from an address, starting at the opposite of the Default', async () => {
            await openMainPage( { hash: '#/appearance' } );
            await click( named( 'Add override' ) );
            const card = named( 'New override' );
            expect( document.activeElement ).toBe( document.getElementById( 'override-address' ) );
            expect( pressed( 'New override' ) ).toBe( 'Dark' );

            document.getElementById( 'override-address' ).value = 'not an address';
            card.requestSubmit();
            await settle();
            expect( problem() ).toContain( 'Enter an address such as example.com.' );
            expect( chrome.storage.sync.set ).not.toHaveBeenCalled();

            document.getElementById( 'override-address' ).value = 'https://www.Example.com/some/page';
            card.requestSubmit();
            await settle();
            expect( extension.state.synced[ 'darkModeSite:example.com' ] ).toBe( 'on' );
            expect( named( 'New override' ) ).toBeNull();
            expect( overrides() ).toEqual( [ 'example.com' ] );
            expect( document.activeElement.textContent ).toBe( 'Dark' );
        } );

        it( 'should start a new override at Light when the Default is Dark, and close it with Escape', async () => {
            await openMainPage( { hash: '#/appearance', synced: { alwaysDarkMode: true } } );
            await click( named( 'Add override' ) );
            expect( pressed( 'New override' ) ).toBe( 'Light' );
            document.getElementById( 'override-address' ).dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Escape', bubbles: true } ) );
            await settle();
            expect( named( 'New override' ) ).toBeNull();
            expect( document.activeElement ).toBe( named( 'Add override' ) );
        } );

        it( 'should have no subtitles and none of the old words', async () => {
            await openMainPage( {
                hash: '#/appearance', synced: { darkModeScheduleEnabled: true, 'darkModeSite:github.com': 'on' }
            } );
            const page = document.getElementById( 'page' );
            expect( page.querySelectorAll( '.shead-text p, .row-details, p:not(.error)' ) ).toHaveLength( 0 );
            expect( page.textContent ).not.toMatch( /At night|Auto|Only when|set differently|Dark mode/ );
        } );
    } );

    describe( 'Video', () => {
        it( 'should show the features with their defaults and save only the one changed', async () => {
            await openMainPage( { hash: '#/youtube' } );
            expect( named( 'Hide Shorts on the Home page' ).checked ).toBe( true );
            expect( named( 'Hide Shorts everywhere else' ).checked ).toBe( false );
            await change( named( 'Mini player on YouTube and YouTube Music' ) );
            expect( extension.state.synced ).toEqual( { youtubeMiniPlayer: false } );
            await change( named( 'Hide Shorts everywhere else' ) );
            expect( extension.state.synced ).toEqual( { youtubeMiniPlayer: false, youtubeHideShortsElsewhere: true } );
        } );

        it.each( [
            [ 'Mini player on LinkedIn Learning', 'linkedinLearningMiniPlayer' ],
            [ 'Mini player on learn.cantrill.io', 'cantrillMiniPlayer' ]
        ] )( 'should switch "%s" by itself', async ( title, key ) => {
            await openMainPage( { hash: '#/youtube' } );
            expect( named( title ).checked ).toBe( true );
            await change( named( title ) );
            expect( extension.state.synced ).toEqual( { [ key ]: false } );
        } );

        it.each( [
            [ {}, 'Mini player on' ],
            [ { linkedinLearningMiniPlayer: false }, 'Mini player on 2 of 3 sites' ],
            [ { youtubeMiniPlayer: false, cantrillMiniPlayer: false }, 'Mini player on 1 of 3 sites' ],
            [ { youtubeMiniPlayer: false, linkedinLearningMiniPlayer: false, cantrillMiniPlayer: false }, 'Mini player off' ]
        ] )( 'should say on Overview where the mini player button is with %j', async ( synced, place ) => {
            await openMainPage( { hash: '#/overview', synced } );
            expect( document.body.textContent ).toContain( `No Shorts on Home \u00b7 ${place}` );
        } );

        it( 'should list the mini player\u2019s sites with their marks, and nothing about its size', async () => {
            await openMainPage( { hash: '#/youtube', local: { miniPlayerLayout: { left: 10, top: 20, width: 500, height: 300 } } } );
            const rows = [ ...document.querySelectorAll( '.rows' )[ 0 ].children ];
            expect( rows.map( row => row.textContent ) ).toEqual( [
                'YYouTube and YouTube Music', 'LLinkedIn Learning', 'Clearn.cantrill.io'
            ] );
            expect( document.body.textContent ).not.toMatch( /Size and position/ );
        } );

        it( 'should follow a change made in the popup', async () => {
            await openMainPage( { hash: '#/youtube' } );
            extension.write( extension.state.synced, 'sync', { youtubeHideShorts: false } );
            expect( named( 'Hide Shorts on the Home page' ).checked ).toBe( false );
            extension.write( extension.state.synced, 'sync', { youtubeHideShortsElsewhere: true } );
            expect( named( 'Hide Shorts everywhere else' ).checked ).toBe( true );
        } );

        it.each( [
            [ {}, 'No Shorts on Home' ],
            [ { youtubeHideShortsElsewhere: true }, 'No Shorts' ],
            [ { youtubeHideShorts: false }, 'Shorts shown' ],
            [ { youtubeHideShorts: false, youtubeHideShortsElsewhere: true }, 'Shorts only on Home' ]
        ] )( 'should say on Overview where Shorts are hidden with %j', async ( synced, shorts ) => {
            await openMainPage( { hash: '#/overview', synced } );
            expect( document.body.textContent ).toContain( `${shorts} \u00b7 Mini player on` );
        } );
    } );

    describe( 'General', () => {
        const order = () => rowsOf( 'Order in the popup' ).map( row => row.dataset.key );

        it( 'should move a tool, save the order, and keep the focus on it', async () => {
            await openMainPage( { hash: '#/general' } );
            expect( named( 'Move Blocking up' ).disabled ).toBe( true );

            await click( named( 'Move Screenshots up' ) );
            expect( order() ).toEqual( [ 'blocking', 'screenshots', 'appearance', 'youtube' ] );
            expect( document.activeElement ).toBe( named( 'Move Screenshots up' ) );

            await click( named( 'Move Screenshots up' ) );
            expect( extension.state.synced.toolOrder ).toEqual( [ 'screenshots', 'blocking', 'appearance', 'youtube' ] );
            expect( document.activeElement ).toBe( named( 'Move Screenshots down' ) );
            expect( document.getElementById( 'announcement' ).textContent ).toBe( 'Screenshots moved to place 1 of 4.' );
            expect( menuNames()[ 1 ] ).toBe( 'Screenshots' );
        } );

        it( 'should put the order back when it cannot be saved', async () => {
            await openMainPage( { hash: '#/general' } );
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Quota reached' ) );
            await click( named( 'Move Video up' ) );
            expect( order() ).toEqual( [ 'blocking', 'appearance', 'screenshots', 'youtube' ] );
            expect( problem() ).toContain( 'Quota reached' );
        } );

        it( 'should open the shortcuts page of the browser', async () => {
            await openMainPage( { hash: '#/general' } );
            await click( byText( 'button', 'Open Chrome shortcuts' ) );
            expect( chrome.tabs.create ).toHaveBeenCalledWith( { url: 'chrome://extensions/shortcuts' } );
        } );
    } );
} );
