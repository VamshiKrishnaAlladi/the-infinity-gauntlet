const { openBlockedPage, settle } = require( '../helpers/blocked-page' );
const { getHiddenFocusable } = require( '../helpers/hidden-focus' );

const ADDRESS = 'https://www.reddit.com/r/mechanicalkeyboards/';
const SEARCH = `?url=${encodeURIComponent( ADDRESS )}`;

describe( 'Blocked page', () => {
    let page;

    const open = async ( options = {} ) => { page = await openBlockedPage( { search: SEARCH, ...options } ); };
    const getText = selector => document.querySelector( selector ).textContent;
    const getButton = label => [ ...document.querySelectorAll( 'button' ) ].find( button => button.textContent.startsWith( label ) );
    const getChoices = () => [ ...document.querySelectorAll( '.choices .muted' ) ].map( wait => wait.textContent );
    const getSent = type => page.sent.filter( message => message.type === type );

    async function press( label ) {
        const button = getButton( label );
        button.focus();
        button.click();
        await settle();
    }

    async function pass( seconds ) {
        jest.advanceTimersByTime( seconds * 1000 );
        await settle();
    }

    function setVisibility( state ) {
        Object.defineProperty( document, 'visibilityState', { configurable: true, value: state } );
    }

    beforeEach( () => {
        jest.useFakeTimers( { doNotFake: [ 'queueMicrotask' ] } );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        setVisibility( 'visible' );
    } );

    afterEach( () => expect( getHiddenFocusable() ).toEqual( [] ) );

    afterEach( () => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    describe( 'what it says', () => {
        it( 'should name the site, the address and the block, and offer the standard waits', async () => {
            await open();
            expect( getText( 'h1' ) ).toBe( 'reddit.com is blocked' );
            expect( document.title ).toBe( 'reddit.com is blocked' );
            expect( getText( '#detail' ) ).toBe( 'You were opening reddit.com/r/mechanicalkeyboards.' );
            expect( getChoices() ).toEqual( [ '10 secs wait', '20 secs wait', '1 min wait' ] );
            expect( document.getElementById( 'card' ).hidden ).toBe( false );
        } );

        it.each( [
            [ 'page:https://www.reddit.com/r/mechanicalkeyboards', 'This page is blocked' ],
            [ 'reddit.com/r', 'This part of reddit.com is blocked' ]
        ] )( 'should let the heading alone say what a block of %s covers', async ( entry, heading ) => {
            await open( { matches: [ entry ] } );
            expect( getText( 'h1' ) ).toBe( heading );
            expect( getText( '#detail' ) ).toBe( 'You were opening reddit.com/r/mechanicalkeyboards.' );
        } );

        it.each( [
            [ 'reddit', 'reddit.com is blocked', 'You blocked every site with \u201creddit\u201d in its name.' ],
            [ '/r/mech', 'This part of reddit.com is blocked', 'You blocked every address with \u201c/r/mech\u201d in it.' ]
        ] )( 'should say what a block of %s covers', async ( entry, heading, reason ) => {
            await open( { matches: [ entry ] } );
            expect( getText( 'h1' ) ).toBe( heading );
            expect( getText( '#detail' ) ).toContain( reason );
        } );

        it( 'should describe the widest block that is still in force', async () => {
            await open( {
                matches: [ 'reddit.com', 'reddit.com/r' ],
                block: { inForce: [ 'reddit.com/r' ] }
            } );
            expect( getText( 'h1' ) ).toBe( 'This part of reddit.com is blocked' );
        } );

        it( 'should name the wider site when a site inside it is opened', async () => {
            await open( { search: '?url=https%3A%2F%2Fold.reddit.com%2F' } );
            expect( getText( 'h1' ) ).toBe( 'old.reddit.com is blocked' );
            expect( getText( '#detail' ) ).toContain( 'You blocked everything on reddit.com.' );
        } );

        it.each( [
            [ 900, '15 mins is up' ], [ 60, 'Your time is up' ], [ 45, 'Your time is up' ]
        ] )( 'should say that the time is up after %i seconds of access', async ( seconds, heading ) => {
            await open( { search: `${SEARCH}&ended=${seconds}` } );
            expect( getText( 'h1' ) ).toBe( heading );
            expect( getText( '#detail' ) ).toBe( 'reddit.com is blocked again.' );
            expect( getChoices() ).toHaveLength( 3 );
        } );

        it.each( [ '', '?url=', '?url=nonsense', '?url=chrome://settings', '?url=javascript:alert(1)' ] )( 'should offer only Go back without an address (%s)', async search => {
            await open( { search } );
            expect( getText( 'h1' ) ).toBe( 'This page is blocked' );
            expect( document.querySelectorAll( 'button' ) ).toHaveLength( 1 );
            expect( page.sent ).toEqual( [] );
        } );

        it( 'should use the chosen length of the wait, and the standard one for an unknown value', async () => {
            await open( { synced: { blockWaitLength: 'long' } } );
            expect( getChoices() ).toEqual( [ '30 secs wait', '1 min wait', '2 mins wait' ] );

            await open( { synced: { blockWaitLength: 'none' } } );
            expect( getChoices() ).toEqual( [ '10 secs wait', '20 secs wait', '1 min wait' ] );
        } );

        it( 'should ignore the old allowed time in seconds', async () => {
            await open( { synced: { bypassDuration: 45 } } );
            expect( document.body.textContent ).not.toContain( '45' );
        } );
    } );

    describe( 'the wait', () => {
        it( 'should count down and only then offer to open the site', async () => {
            await open();
            await press( '15 mins' );
            expect( getText( 'h2' ) ).toBe( 'Allow for 15 mins' );
            expect( getText( '.count' ) ).toBe( '20' );
            expect( document.activeElement ).toBe( document.querySelector( 'h2' ) );

            await pass( 6 );
            expect( getText( '.count' ) ).toBe( '14' );
            expect( document.querySelector( '.bar i' ).style.width ).toBe( '30%' );
            expect( getButton( 'Open' ) ).toBeUndefined();
            expect( getSent( 'addBypass' ) ).toEqual( [] );

            await pass( 14 );
            expect( getText( 'h2' ) ).toBe( 'Still want to open it?' );
            await press( 'Open reddit.com for 15 mins' );
            expect( getSent( 'addBypass' ) ).toEqual( [ { type: 'addBypass', url: ADDRESS, minutes: 15 } ] );
            expect( page.openInPlace ).toHaveBeenCalledTimes( 1 );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
        } );

        it( 'should pause while the page is out of view', async () => {
            await open();
            await press( '5 mins' );
            await pass( 4 );
            setVisibility( 'hidden' );
            await pass( 60 );
            expect( getText( '.count' ) ).toBe( '6' );

            setVisibility( 'visible' );
            await pass( 6 );
            expect( getText( 'h2' ) ).toBe( 'Still want to open it?' );
        } );

        it( 'should not count a changed clock or time asleep', async () => {
            await open();
            await press( '1 hr' );
            await pass( 1 );
            jest.setSystemTime( Date.now() + 3600000 );
            await pass( 1 );
            expect( getText( '.count' ) ).toBe( '58' );

            const now = performance.now();
            const clock = jest.spyOn( performance, 'now' ).mockReturnValue( now + 3600000 );
            await pass( 0.2 );
            clock.mockRestore();
            expect( Number( getText( '.count' ) ) ).toBeGreaterThanOrEqual( 56 );
        } );

        it( 'should start from the beginning after choosing a different time', async () => {
            await open();
            await press( '15 mins' );
            await pass( 15 );
            await press( 'Choose a different time' );
            expect( getChoices() ).toHaveLength( 3 );
            await pass( 30 );
            expect( getChoices() ).toHaveLength( 3 );

            await press( '15 mins' );
            expect( getText( '.count' ) ).toBe( '20' );
        } );

        it( 'should ask for a new wait when a finished one goes unused for five minutes', async () => {
            await open();
            await press( '5 mins' );
            await pass( 10 );
            await pass( 299 );
            expect( getButton( 'Open reddit.com' ) ).toBeDefined();
            await pass( 1 );
            expect( getChoices() ).toHaveLength( 3 );
        } );

        it( 'should ask for a new wait when Back returns to a finished one', async () => {
            await open();
            await press( '5 mins' );
            await pass( 10 );
            const event = new Event( 'pageshow' );
            Object.defineProperty( event, 'persisted', { value: true } );
            window.dispatchEvent( event );
            await settle();
            expect( getChoices() ).toHaveLength( 3 );
        } );

        it( 'should stay ready and say so when opening fails', async () => {
            await open();
            await press( '5 mins' );
            await pass( 10 );
            page.answers.addBypass = async () => ( { success: false, error: 'Storage full' } );
            await press( 'Open reddit.com' );
            expect( getText( '[role="alert"]' ) ).toBe( 'Couldn\u2019t open it. Storage full' );
            expect( page.openInPlace ).not.toHaveBeenCalled();
            expect( getButton( 'Open reddit.com' ).disabled ).toBe( false );
        } );
    } );

    describe( 'keeping up with changes', () => {
        it.each( [
            [ 'the block is removed', { matches: [], inForce: [] }, { blockedUrls: {} } ],
            [ 'Blocking is switched off', { isOn: false }, { 'toolEnabled:blocking': {} } ]
        ] )( 'should open the site when %s', async ( name, block, changes ) => {
            await open();
            Object.assign( page.status, block );
            await page.change( changes );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
        } );

        it( 'should not let a website open a file through this page', async () => {
            const search = '?url=file:///Users/me/notes.html';
            await open( { search, matches: [] } );
            expect( getText( 'h1' ) ).toBe( 'This page is not blocked' );
            expect( page.openInPlace ).not.toHaveBeenCalled();

            await open( { search, matches: [ '/notes' ] } );
            Object.assign( page.status, { matches: [], inForce: [] } );
            await page.change( { blockedUrls: {} } );
            expect( page.openInPlace ).toHaveBeenCalledWith( 'file:///Users/me/notes.html' );
        } );

        it( 'should offer the site without a wait while it is allowed, then block it again', async () => {
            await open( { block: { inForce: [], bypass: { expiresAt: Date.now() + 90000, durationMs: 300000 } } } );
            expect( getText( 'h1' ) ).toBe( 'reddit.com is allowed for now' );
            expect( getText( '#step p' ) ).toBe( 'Blocked again in 1:30' );
            expect( page.openInPlace ).not.toHaveBeenCalled();

            Object.assign( page.status, { inForce: page.status.matches, bypass: null } );
            await pass( 90 );
            expect( getText( 'h1' ) ).toBe( 'reddit.com is blocked' );
            expect( getChoices() ).toHaveLength( 3 );
        } );

        it( 'should not restart a wait when something else changes', async () => {
            await open();
            await press( '15 mins' );
            await pass( 5 );
            await page.change( { blockedUrls: {} } );
            await page.change( { allowedUntil: {} }, 'local' );
            expect( getText( '.count' ) ).toBe( '15' );
        } );

        it( 'should explain when the block cannot be checked', async () => {
            await open();
            page.answers.getBlockingStatus = async () => { throw new Error( 'No answer' ); };
            await page.change( { blockedUrls: {} } );
            expect( getText( '[role="alert"]' ) ).toContain( 'Couldn\u2019t check this block' );
            expect( page.openInPlace ).not.toHaveBeenCalled();
        } );
    } );

    it( 'should ask the worker to go back in its own tab', async () => {
        await open();
        await press( 'Go back' );
        expect( getSent( 'goBack' ) ).toEqual( [ { type: 'goBack', tabId: 7 } ] );

        page.answers.goBack = async () => ( { success: false, error: 'No tab' } );
        await press( 'Go back' );
        expect( getText( '[role="alert"]' ) ).toBe( 'Couldn\u2019t go back. No tab' );
    } );
} );

describe( 'Opening in place', () => {
    it( 'should open a file through its tab, since a page may not', async () => {
        const { openInPlace } = jest.requireActual( '../../src/utils/open-in-place' );
        chrome.tabs.getCurrent.mockResolvedValue( { id: 7 } );
        await openInPlace( 'file:///Users/me/notes.html' );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: 'file:///Users/me/notes.html' } );
    } );
} );
