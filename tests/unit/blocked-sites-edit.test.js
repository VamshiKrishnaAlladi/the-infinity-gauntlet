const { BODY, createExtension } = require( '../helpers/main-page' );

const FUN = {
    id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ],
    earnMinutes: 10, spendMinutes: 10, expiryDays: 7, capMinutes: 120
};

describe( 'Editing a blocked site in place', () => {
    let extension;

    const settle = async () => { for ( let turn = 0; turn < 60; turn++ ) await Promise.resolve(); };
    const named = name => document.querySelector( `[aria-label="${name}"]` );
    const list = () => named( 'Blocked sites' );
    const rowOf = key => [ ...list().children ].find( row => row.dataset.key === key );
    const field = () => list().querySelector( 'input' );
    const getButton = label => [ ...document.querySelectorAll( 'button' ) ].find( button => button.textContent === label );
    const getUrls = () => extension.state.synced.blockedUrls;
    const sent = type => chrome.runtime.sendMessage.mock.calls.map( ( [ message ] ) => message ).filter( message => message.type === type );
    const problem = () => rowOf( 'a.com' ).querySelector( '[role="alert"]:not([hidden])' )?.textContent || '';

    async function openBlocking( synced = {} ) {
        history.replaceState( null, '', '/#/blocking' );
        extension = createExtension( { synced: { blockedUrls: [ 'a.com', 'page:https://b.com/x' ], ...synced } } );
        document.body.innerHTML = BODY;
        jest.isolateModules( () => { require( '../../src/main' ); } );
        await settle();
    }

    async function press( element ) {
        element.focus();
        element.click();
        await settle();
    }

    function type( value ) {
        field().value = value;
        field().dispatchEvent( new Event( 'input', { bubbles: true } ) );
    }

    async function key( name ) {
        field().dispatchEvent( new KeyboardEvent( 'keydown', { key: name, bubbles: true, cancelable: true } ) );
        await settle();
    }

    async function submit() {
        field().form.dispatchEvent( new Event( 'submit', { bubbles: true, cancelable: true } ) );
        await settle();
    }

    async function pass( seconds ) {
        jest.advanceTimersByTime( seconds * 1000 );
        await settle();
    }

    beforeEach( () => {
        jest.useFakeTimers( { doNotFake: [ 'queueMicrotask' ] } );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        window.scrollTo = () => { };
        Object.defineProperty( document, 'visibilityState', { configurable: true, value: 'visible' } );
    } );

    afterEach( () => {
        jest.useRealTimers();
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    it( 'should turn an entry into a field in its own row when clicked, with its scope', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        expect( field().closest( 'li' ) ).toBe( rowOf( 'a.com' ) );
        expect( field().value ).toBe( 'a.com' );
        expect( document.activeElement ).toBe( field() );
        expect( rowOf( 'a.com' ).querySelector( 'select' ).value ).toBe( 'site' );

        await press( named( 'Edit b.com/x' ) );
        expect( field().value ).toBe( 'https://b.com/x' );
        expect( rowOf( 'page:https://b.com/x' ).querySelector( 'select' ).value ).toBe( 'page' );
        expect( list().querySelectorAll( 'input' ) ).toHaveLength( 1 );
    } );

    it( 'should put it back as it was on Escape, and give the focus back', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        type( 'c.com' );
        await key( 'Escape' );
        expect( field() ).toBeNull();
        expect( document.activeElement ).toBe( named( 'Edit a.com' ) );
        expect( sent( 'addUrl' ) ).toEqual( [] );
        expect( getUrls() ).toEqual( [ 'a.com', 'page:https://b.com/x' ] );
    } );

    it( 'should add the new entry at once and remove the old one after the wait, shown in its row', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        type( 'c.com' );
        await submit();

        expect( getUrls() ).toEqual( [ 'a.com', 'page:https://b.com/x', 'c.com' ] );
        expect( rowOf( 'a.com' ).textContent ).toBe( 'Aa.comChanged to c.com \u00b7 removing in 1:00Keep blocked' );
        expect( document.activeElement ).toBe( named( 'Keep a.com blocked' ) );

        await pass( 60 );
        expect( getUrls() ).toEqual( [ 'page:https://b.com/x', 'c.com' ] );
    } );

    it( 'should save when the field is left', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        type( 'a.com/news' );
        rowOf( 'a.com' ).querySelector( 'select' ).value = 'section';
        field().dispatchEvent( new FocusEvent( 'focusout', { bubbles: true, relatedTarget: document.body } ) );
        await settle();
        expect( sent( 'addUrl' ) ).toEqual( [ expect.objectContaining( { url: 'a.com/news' } ) ] );
        expect( rowOf( 'a.com' ).textContent ).toContain( 'removing in 1:00' );
    } );

    it( 'should change nothing when the entry stays the same', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        type( 'https://A.com/' );
        await submit();
        expect( field() ).toBeNull();
        expect( sent( 'addUrl' ) ).toEqual( [] );
        expect( document.activeElement ).toBe( named( 'Edit a.com' ) );
    } );

    it( 'should check it like a new entry, keeping the field open with the problem', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        type( 'not an address' );
        await submit();
        expect( problem() ).toBe( 'Enter an address such as example.com.' );
        expect( field().getAttribute( 'aria-invalid' ) ).toBe( 'true' );

        type( 'https://b.com/x' );
        rowOf( 'a.com' ).querySelector( 'select' ).value = 'page';
        await submit();
        expect( problem() ).toBe( 'b.com/x is already blocked.' );
        expect( sent( 'addUrl' ) ).toEqual( [] );
    } );

    it( 'should ask in the row before hard-blocking a group site, and keep things as they are when asked', async () => {
        await openBlocking( { earnedTimeGroups: [ FUN ] } );
        await press( named( 'Edit a.com' ) );
        type( 'youtube.com/watch' );
        rowOf( 'a.com' ).querySelector( 'select' ).value = 'section';
        await submit();
        expect( rowOf( 'a.com' ).querySelector( '.prompt' ).textContent ).toContain( 'youtube.com/watch is a Spend site in Fun' );
        expect( document.activeElement ).toBe( getButton( 'Hard-block it' ) );

        await press( getButton( 'Keep it a Spend site' ) );
        expect( sent( 'addUrl' ) ).toEqual( [] );
        expect( field() ).toBeNull();
        expect( getUrls() ).toEqual( [ 'a.com', 'page:https://b.com/x' ] );
    } );

    it( 'should hard-block a group site from the row when chosen, and still wait to remove the old entry', async () => {
        await openBlocking( { earnedTimeGroups: [ FUN ] } );
        await press( named( 'Edit a.com' ) );
        type( 'youtube.com/watch' );
        rowOf( 'a.com' ).querySelector( 'select' ).value = 'section';
        await submit();
        await press( getButton( 'Hard-block it' ) );
        expect( sent( 'addUrl' ) ).toEqual( [ { type: 'addUrl', url: 'youtube.com/watch', replaceGroupSites: true } ] );
        expect( rowOf( 'a.com' ).textContent ).toContain( 'Changed to youtube.com/watch' );
    } );

    it( 'should keep the field, its text and the focus while the list is drawn again', async () => {
        await openBlocking();
        await press( named( 'Edit a.com' ) );
        const input = field();
        type( 'a.co' );
        extension.write( extension.state.synced, 'sync', { blockedUrls: [ ...getUrls(), 'd.com' ] } );
        await settle();
        expect( list().children ).toHaveLength( 3 );
        expect( field() ).toBe( input );
        expect( input.value ).toBe( 'a.co' );
        expect( document.activeElement ).toBe( input );
    } );

    it( 'should use the same trash icon to remove an entry', async () => {
        await openBlocking();
        expect( named( 'Remove a.com' ).querySelector( '.icon' ).dataset.icon ).toBe( 'trash' );
    } );
} );
