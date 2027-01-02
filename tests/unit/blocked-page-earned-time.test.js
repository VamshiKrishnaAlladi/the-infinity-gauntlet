const { openBlockedPage, settle } = require( '../helpers/blocked-page' );

const ADDRESS = 'https://www.youtube.com/watch?v=1';
const SEARCH = `?url=${encodeURIComponent( ADDRESS )}`;

function makeGroup( overrides = {} ) {
    return {
        id: 'fun', name: 'Fun', earnSites: [ 'learn.example', 'page:https://read.example/a' ],
        rate: '10 mins on Earn sites earns 10 mins', balanceMs: 0, loanMs: 0, ...overrides
    };
}

function outOfTime( groups = [ makeGroup() ], lenderId = 'fun', borrowMinutes = [ 5, 10 ] ) {
    const balanceMs = groups.reduce( ( total, group ) => total + group.balanceMs, 0 );
    return { role: 'spend', groups, balanceMs, isOut: true, lenderId, borrowMinutes };
}

function owing( group, borrowMinutes = [] ) {
    return outOfTime( [ makeGroup( group ) ], borrowMinutes.length > 0 ? 'fun' : null, borrowMinutes );
}

const EARN_SITES = [ 'learn.example', 'page:https://read.example/a', 'a.example', 'b.example', 'c.example' ];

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

    it( 'should list only the first three Earn sites at 0:00', async () => {
        page = await open( outOfTime( [ makeGroup( { earnSites: EARN_SITES } ) ] ) );
        expect( document.querySelectorAll( '.earn-links a' ) ).toHaveLength( 3 );
    } );

    it( 'should name every group when the site is in several', async () => {
        page = await open( outOfTime( [ makeGroup(), makeGroup( { id: 'b', name: 'Books' } ) ] ) );
        expect( getText( '#detail' ) ).toContain( 'every group it is in (Fun, Books) is at 0:00' );
        expect( document.querySelectorAll( '.earn-group' ) ).toHaveLength( 2 );
    } );

    it( 'should offer 5 or 10 mins at 0:00, then borrow and open the site, which asks before spending', async () => {
        page = await open( outOfTime() );
        page.answers.borrowEarnedTime = async () => ( { success: true, groupName: 'Fun' } );

        expect( getText( '#step' ) ).toContain( 'Borrow from Fun' );
        expect( [ ...document.querySelectorAll( '#step button' ) ].map( button => button.textContent ) ).toEqual( [ 'Borrow 5 mins', 'Borrow 10 mins' ] );
        await press( 'Borrow 10 mins' );

        expect( page.sent ).toContainEqual( { type: 'borrowEarnedTime', url: ADDRESS, minutes: 10 } );
        expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
        expect( page.sent ).not.toContainEqual( { type: 'confirmSpend' } );
    } );

    it( 'should say what is owed at the limit, link every Earn site, and offer no loan', async () => {
        page = await open( owing( { balanceMs: -600000, loanMs: 600000, earnSites: EARN_SITES } ) );

        expect( getText( 'h1' ) ).toBe( 'You owe 10:00' );
        expect( getText( '#detail' ) ).toContain( 'It opens again once Fun is back to 0:00.' );
        expect( getButton( 'Borrow' ) ).toBeUndefined();
        expect( getText( '.earn-group .num.owed' ) ).toBe( '\u221210:00' );
        const links = [ ...document.querySelectorAll( '.earn-links a' ) ].map( link => link.getAttribute( 'href' ) );
        expect( links ).toEqual( [ 'https://learn.example', 'https://read.example/a', 'https://a.example', 'https://b.example', 'https://c.example' ] );
    } );

    it( 'should offer no loan while a closed loan is paid back', async () => {
        page = await open( owing( { balanceMs: -30000 } ) );
        expect( getText( 'h1' ) ).toBe( 'You owe 0:30' );
        expect( getButton( 'Borrow' ) ).toBeUndefined();
        expect( getText( '#step' ) ).toContain( 'Earn back to 0:00 to open Spend sites again.' );
    } );

    it( 'should offer 5 mins more once a 5 mins loan is used up and not yet paid back', async () => {
        page = await open( owing( { balanceMs: -300000, loanMs: 300000 }, [ 5 ] ) );
        page.answers.borrowEarnedTime = async () => ( { success: true, groupName: 'Fun' } );

        expect( getText( 'h1' ) ).toBe( 'You owe 5:00' );
        expect( [ ...document.querySelectorAll( '#step button' ) ].map( button => button.textContent ) ).toEqual( [ 'Borrow 5 mins more' ] );
        expect( getText( '#step' ) ).toContain( 'down to \u221210:00 in all' );
        await press( 'Borrow 5 mins more' );
        expect( page.sent ).toContainEqual( { type: 'borrowEarnedTime', url: ADDRESS, minutes: 5 } );
    } );

    describe( 'with time left', () => {
        const withTime = ( balanceMs = 754000 ) => (
            { role: 'spend', groups: [ makeGroup( { balanceMs } ) ], balanceMs, remainingMs: balanceMs, isOut: false }
        );

        it( 'should stay put and offer to open the site, which then asks before spending', async () => {
            page = await open( withTime() );
            expect( page.openInPlace ).not.toHaveBeenCalled();
            expect( getText( 'h1' ) ).toBe( 'youtube.com has earned time again' );
            expect( getText( '#step' ) ).toContain( '12:34 to spend' );

            await press( 'Open youtube.com' );
            expect( page.openInPlace ).toHaveBeenCalledWith( ADDRESS );
            expect( page.sent ).not.toContainEqual( { type: 'confirmSpend' } );
        } );

        it( 'should not open the site by itself when time is earned back while it waits, only say so', async () => {
            page = await open( owing( { balanceMs: -600000, loanMs: 600000 } ) );
            Object.assign( page.status, { earnedTime: owing( { balanceMs: -2000 } ) } );
            await page.change( { earnedTime: { newValue: {} } }, 'local' );
            Object.assign( page.status, { earnedTime: withTime( 3000 ) } );
            await page.change( { earnedTime: { newValue: {} } }, 'local' );
            const button = getButton( 'Open youtube.com' );
            Object.assign( page.status, { earnedTime: withTime( 9000 ) } );
            await page.change( { earnedTime: { newValue: {} } }, 'local' );
            jest.advanceTimersByTime( 60000 );
            await settle();

            expect( page.openInPlace ).not.toHaveBeenCalled();
            expect( getText( '#step' ) ).toContain( '0:09 to spend' );
            expect( getButton( 'Open youtube.com' ) ).toBe( button );
        } );
    } );
} );
