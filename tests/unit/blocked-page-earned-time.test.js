const { openBlockedPage, settle } = require( '../helpers/blocked-page' );

const ADDRESS = 'https://www.youtube.com/watch?v=1';
const SEARCH = `?url=${encodeURIComponent( ADDRESS )}`;

function makeGroup( overrides = {} ) {
    return {
        id: 'fun', name: 'Fun', earnSites: [ 'learn.example', 'page:https://read.example/a' ],
        rate: '10 min on Earn sites earns 10 min', balanceMs: 0, debtMs: 0, ...overrides
    };
}

function outOfTime( groups = [ makeGroup() ], lenderId = 'fun' ) {
    return { role: 'spend', groups, balanceMs: 0, isOut: true, lenderId };
}

describe( 'Blocked page with earned time', () => {
    let page;

    const open = earnedTime => openBlockedPage( { search: SEARCH, matches: [], block: { earnedTime } } );
    const getText = selector => document.querySelector( selector ).textContent;
    const getButton = label => [ ...document.querySelectorAll( 'button' ) ].find( button => button.textContent.startsWith( label ) );

    async function press( label ) {
        getButton( label ).click();
        await settle();
    }

    beforeEach( () => {
        jest.useFakeTimers( { doNotFake: [ 'queueMicrotask' ] } );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
    } );

    afterEach( () => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    it( 'should show the balance, links to Earn sites and no wait when a Spend site is out of time', async () => {
        page = await open( outOfTime() );

        expect( getText( 'h1' ) ).toBe( 'No earned time left' );
        expect( getText( '#detail' ) ).toContain( 'youtube.com is a Spend site, and Fun is at 0:00.' );
        expect( getText( '.earn-group' ) ).toContain( 'Balance 0:00' );
        const links = [ ...document.querySelectorAll( '.earn-links a' ) ].map( link => [ link.textContent, link.getAttribute( 'href' ) ] );
        expect( links ).toEqual( [ [ 'Go to learn.example', 'https://learn.example' ], [ 'Go to read.example/a', 'https://read.example/a' ] ] );
        expect( document.querySelector( '.choices' ) ).toBeNull();
        expect( page.openInPlace ).not.toHaveBeenCalled();
    } );

    it( 'should name every group when the site is in several', async () => {
        page = await open( outOfTime( [ makeGroup(), makeGroup( { id: 'b', name: 'Books' } ) ] ) );
        expect( getText( '#detail' ) ).toContain( 'every group it is in (Fun, Books) is at 0:00' );
        expect( document.querySelectorAll( '.earn-group' ) ).toHaveLength( 2 );
    } );

    it( 'should borrow time and open the site', async () => {
        page = await open( outOfTime() );
        page.answers.borrowEarnedTime = async () => ( { success: true, groupName: 'Fun' } );

        expect( getText( '#step' ) ).toContain( 'Borrow from Fun.' );
        await press( 'Borrow 10 min' );

        expect( page.sent ).toContainEqual( { type: 'borrowEarnedTime', url: ADDRESS, minutes: 10 } );
        expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
    } );

    it( 'should say why it can\u2019t lend while a loan is unpaid, and show the debt', async () => {
        page = await open( outOfTime( [ makeGroup( { debtMs: 300000 } ) ], null ) );

        expect( getButton( 'Borrow' ) ).toBeUndefined();
        expect( getText( '#step' ) ).toContain( 'Fun still owes time.' );
        expect( getText( '.earn-group' ) ).toContain( 'Owes 5:00' );
    } );

    describe( 'asking before spending', () => {
        const withTime = ( groups = [ makeGroup( { balanceMs: 754000 } ) ], extra = {} ) => (
            { role: 'spend', groups, balanceMs: groups.reduce( ( total, group ) => total + group.balanceMs, 0 ), isOut: false, isConfirmed: false, ...extra }
        );

        it( 'should say the time counts against the balance, and show what is left', async () => {
            page = await open( withTime() );

            expect( getText( 'h1' ) ).toBe( 'youtube.com uses earned time' );
            expect( getText( '#detail' ) ).toContain( 'Time here counts against your balance.' );
            expect( getText( '.time-left' ) ).toBe( '12:34' );
            expect( document.querySelector( '.shares' ) ).toBeNull();
            expect( getButton( 'Continue' ) ).toBeDefined();
            expect( getButton( 'Go back' ) ).toBeDefined();
            expect( page.openInPlace ).not.toHaveBeenCalled();
        } );

        it( 'should show each group when the site is in several', async () => {
            page = await open( withTime( [ makeGroup( { balanceMs: 60000 } ), makeGroup( { id: 'b', name: 'Books', balanceMs: 30000 } ) ] ) );
            expect( getText( '.time-left' ) ).toBe( '1:30' );
            expect( [ ...document.querySelectorAll( '.shares li' ) ].map( item => item.textContent ) ).toEqual( [ 'Fun1:00', 'Books0:30' ] );
        } );

        it( 'should open the site only after Continue', async () => {
            page = await open( withTime() );
            page.answers.confirmSpend = async () => ( { success: true } );

            await press( 'Continue' );

            expect( page.sent ).toContainEqual( { type: 'confirmSpend' } );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
        } );

        it( 'should stay and say so when Continue fails', async () => {
            page = await open( withTime() );
            page.answers.confirmSpend = async () => ( { success: false, error: 'Nope' } );
            await press( 'Continue' );
            expect( page.openInPlace ).not.toHaveBeenCalled();
            expect( getText( '#step' ) ).toContain( 'Time left' );
        } );

        it( 'should ask once time is earned while the block page waits', async () => {
            page = await open( outOfTime() );
            Object.assign( page.status, { earnedTime: withTime( undefined, { isConfirmed: true } ) } );

            await page.change( { earnedTime: { newValue: {} } }, 'local' );

            expect( getText( 'h1' ) ).toBe( 'youtube.com uses earned time' );
            expect( page.openInPlace ).not.toHaveBeenCalled();
        } );

        it( 'should open a tab that already pressed Continue', async () => {
            page = await open( withTime( undefined, { isConfirmed: true } ) );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
        } );
    } );
} );
