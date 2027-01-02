const { BODY, createExtension } = require( '../helpers/main-page' );

describe( 'Weakening a block on the main page', () => {
    let extension;
    let changePage;

    const settle = async () => { for ( let turn = 0; turn < 60; turn++ ) await Promise.resolve(); };
    const named = name => document.querySelector( `[aria-label="${name}"]` );
    const getButton = label => [ ...document.querySelectorAll( 'button' ) ].find( button => button.textContent === label );
    const getBar = () => document.querySelector( '.pending-chip:not([hidden])' )?.textContent;
    const getUrls = () => extension.state.synced.blockedUrls;
    const getChosen = () => document.querySelector( '.seg [aria-pressed="true"]' ).textContent;

    async function openMainPage( hash, synced = {} ) {
        history.replaceState( null, '', `/${hash}` );
        extension = createExtension( { synced: { blockedUrls: [ 'a.com', 'page:https://b.com/x' ], ...synced } } );
        document.body.innerHTML = BODY;
        jest.spyOn( window, 'addEventListener' ).mockImplementation( ( type, listener ) => {
            if ( type === 'hashchange' ) changePage = listener;
        } );
        jest.isolateModules( () => { require( '../../src/main' ); } );
        await settle();
    }

    async function follow( hash ) {
        history.replaceState( null, '', `/${hash}` );
        await changePage();
        await settle();
    }

    async function press( element ) {
        element.focus();
        element.click();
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
        window.scrollTo = () => { };
        setVisibility( 'visible' );
    } );

    afterEach( () => {
        jest.useRealTimers();
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    describe( 'removing a site', () => {
        it( 'should take 60 seconds, then remove by the stored value', async () => {
            await openMainPage( '#/blocking' );
            await press( named( 'Remove b.com/x' ) );
            const row = named( 'Blocked sites' ).children[ 0 ];
            expect( row.textContent ).toBe( 'Bb.com/xRemoving in 1:00Keep blocked' );
            expect( document.activeElement ).toBe( named( 'Keep b.com/x blocked' ) );
            expect( named( 'Keep b.com/x blocked' ).closest( '.pending-chip' ).parentElement ).toBe( row );
            expect( named( 'Keep b.com/x blocked' ).querySelector( '.icon' ).dataset.icon ).toBe( 'undo' );

            await pass( 59 );
            expect( row.textContent ).toContain( 'Removing in 0:01' );
            expect( getUrls() ).toHaveLength( 2 );

            await pass( 1 );
            expect( getUrls() ).toEqual( [ 'a.com' ] );
            expect( named( 'Blocked sites' ).children ).toHaveLength( 1 );
            expect( document.activeElement ).toBe( named( 'Blocked sites' ) );
        } );

        it( 'should keep a site when asked, and give the focus back', async () => {
            await openMainPage( '#/blocking' );
            await press( named( 'Remove a.com' ) );
            await pass( 30 );
            await press( named( 'Keep a.com blocked' ) );
            expect( document.activeElement ).toBe( named( 'Remove a.com' ) );
            await pass( 60 );
            expect( getUrls() ).toHaveLength( 2 );
        } );

        it( 'should count several at once, and keep counting on another page of the main page', async () => {
            await openMainPage( '#/blocking' );
            await press( named( 'Remove a.com' ) );
            await pass( 20 );
            await press( named( 'Remove b.com/x' ) );
            await follow( '#/general' );
            await pass( 40 );
            expect( getUrls() ).toEqual( [ 'page:https://b.com/x' ] );

            await follow( '#/blocking' );
            expect( named( 'Blocked sites' ).textContent ).toContain( 'Removing in 0:20' );
        } );

        it( 'should pause while the page is out of view', async () => {
            await openMainPage( '#/blocking' );
            await press( named( 'Remove a.com' ) );
            setVisibility( 'hidden' );
            await pass( 300 );
            expect( getUrls() ).toHaveLength( 2 );
            expect( named( 'Blocked sites' ).textContent ).toContain( 'Removing in 1:00' );
        } );

        it( 'should explain a failure and offer to remove it again', async () => {
            await openMainPage( '#/blocking' );
            extension.state.failures.removeUrl = 'Storage full';
            await press( named( 'Remove a.com' ) );
            await pass( 60 );
            expect( document.querySelector( '[role="alert"]:not([hidden])' ).textContent ).toContain( 'Storage full' );
            expect( named( 'Remove a.com' ) ).not.toBeNull();
        } );

        it( 'should stop counting when the site is removed elsewhere', async () => {
            await openMainPage( '#/blocking' );
            await press( named( 'Remove a.com' ) );
            extension.write( extension.state.synced, 'sync', { blockedUrls: [] } );
            await settle();
            extension.write( extension.state.synced, 'sync', { blockedUrls: [ 'a.com' ] } );
            await settle();
            await pass( 60 );
            expect( getUrls() ).toEqual( [ 'a.com' ] );
        } );
    } );

    describe.each( [ [ 'Overview', '#/overview' ], [ 'its own page', '#/blocking' ] ] )( 'turning Blocking off from %s', ( name, hash ) => {
        const isOn = () => extension.state.synced[ 'toolEnabled:blocking' ];
        // The chip stands in for the row's details on Overview. A page header has nothing for it to hide.
        const standInHidden = element => [ ...element.closest( 'header, li' ).querySelectorAll( '.row-details' ) ].map( details => details.hidden );
        const onOverview = hidden => name === 'Overview' ? [ hidden ] : [];

        it( 'should take 60 seconds, with the switch on until then', async () => {
            await openMainPage( hash );
            await press( named( 'Blocking' ) );
            expect( getBar() ).toBe( 'Blocking turns off in 1:00Keep as it is' );
            expect( document.querySelector( '.pending-chip:not([hidden]) b' ).textContent ).toBe( 'Blocking' );
            expect( named( 'Keep Blocking on' ).className ).toBe( 'chip-keep' );
            expect( standInHidden( named( 'Keep Blocking on' ) ) ).toEqual( onOverview( true ) );
            expect( named( 'Blocking' ).checked ).toBe( true );
            await pass( 59 );
            expect( isOn() ).toBeUndefined();

            await pass( 1 );
            expect( isOn() ).toBe( false );
            expect( named( 'Blocking' ).checked ).toBe( false );
            expect( getBar() ).toBeUndefined();
        } );

        it( 'should stay on when asked, and turn on again at once', async () => {
            await openMainPage( hash );
            await press( named( 'Blocking' ) );
            await press( named( 'Keep Blocking on' ) );
            expect( getBar() ).toBeUndefined();
            expect( standInHidden( named( 'Blocking' ) ) ).toEqual( onOverview( false ) );
            expect( document.activeElement ).toBe( named( 'Blocking' ) );
            await pass( 60 );
            expect( isOn() ).toBeUndefined();

            extension.write( extension.state.synced, 'sync', { 'toolEnabled:blocking': false } );
            await settle();
            await press( named( 'Blocking' ) );
            expect( isOn() ).toBe( true );
        } );
    } );

    it( 'should show one countdown on both pages, without starting over', async () => {
        await openMainPage( '#/overview' );
        await press( named( 'Blocking' ) );
        await pass( 20 );
        await follow( '#/blocking' );
        await press( named( 'Blocking' ) );
        expect( getBar() ).toContain( 'in 0:40' );
    } );

    it( 'should switch the other tools off at once', async () => {
        await openMainPage( '#/overview' );
        await press( named( 'Video' ) );
        expect( extension.state.synced[ 'toolEnabled:youtube' ] ).toBe( false );
        expect( getBar() ).toBeUndefined();
    } );

    describe( 'the length of the wait', () => {
        const getSaved = () => extension.state.synced.blockWaitLength;

        it( 'should lengthen at once', async () => {
            await openMainPage( '#/blocking' );
            expect( getChosen() ).toBe( 'Standard' );
            await press( getButton( 'Long' ) );
            expect( [ getSaved(), getChosen() ] ).toEqual( [ 'long', 'Long' ] );
            expect( document.querySelector( '.row-details' ).textContent ).toBe( '30 secs for 5 mins \u00b7 1 min for 15 mins \u00b7 2 mins for 1 hr' );
            expect( document.activeElement ).toBe( getButton( 'Long' ) );
        } );

        it( 'should shorten after 60 seconds', async () => {
            await openMainPage( '#/blocking' );
            await press( getButton( 'Short' ) );
            expect( getBar() ).toBe( 'Short applies in 1:00Keep as it is' );
            expect( getChosen() ).toBe( 'Standard' );
            expect( [ ...document.querySelectorAll( '.pending-choice' ) ].map( button => button.textContent ) ).toEqual( [ 'Short' ] );
            expect( document.querySelector( '.row-details' ).hidden ).toBe( true );
            expect( named( 'Keep the wait as it is' ).closest( '.row-text' ) ).not.toBeNull();
            await pass( 59 );
            expect( getSaved() ).toBeUndefined();
            await pass( 1 );
            expect( [ getSaved(), getChosen(), getBar() ] ).toEqual( [ 'short', 'Short', undefined ] );
            expect( document.querySelectorAll( '.pending-choice' ) ).toHaveLength( 0 );
            expect( document.querySelector( '.row-details' ).textContent ).toBe( '5 secs for 5 mins \u00b7 10 secs for 15 mins \u00b7 30 secs for 1 hr' );
            expect( document.querySelector( '.row-details' ).hidden ).toBe( false );
        } );

        it( 'should drop a pending shortening when the wait is lengthened', async () => {
            await openMainPage( '#/blocking' );
            await press( getButton( 'Short' ) );
            await press( getButton( 'Long' ) );
            await pass( 60 );
            expect( getSaved() ).toBe( 'long' );
        } );

        it( 'should start over when a different shorter wait is chosen', async () => {
            await openMainPage( '#/blocking', { blockWaitLength: 'long' } );
            await press( getButton( 'Short' ) );
            await pass( 50 );
            await press( getButton( 'Standard' ) );
            expect( getBar() ).toContain( 'Standard applies in 1:00' );
        } );
    } );
} );
