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
        expect( getText( '.earn-group' ) ).toContain( 'Balance \u22125:00 owed' );
        expect( getText( '.earn-group .num.owed' ) ).toBe( '\u22125:00' );
    } );

    describe( 'with time left', () => {
        const withTime = () => ( { role: 'spend', groups: [ makeGroup( { balanceMs: 754000 } ) ], balanceMs: 754000, isOut: false } );

        it( 'should open the site, which asks before spending on the page itself', async () => {
            page = await open( withTime() );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
            expect( page.sent ).not.toContainEqual( { type: 'confirmSpend' } );
        } );

        it( 'should open the site once time is earned while the block page waits', async () => {
            page = await open( outOfTime() );
            expect( page.openInPlace ).not.toHaveBeenCalled();
            Object.assign( page.status, { earnedTime: withTime() } );
            await page.change( { earnedTime: { newValue: {} } }, 'local' );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
        } );
    } );
} );
