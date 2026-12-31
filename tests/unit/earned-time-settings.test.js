const { BODY, createExtension, settle } = require( '../helpers/main-page' );
const { installCanvas } = require( '../helpers/canvas' );

const FUN = {
    id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ],
    earnMinutes: 10, spendMinutes: 10, expiryDays: 7, capMinutes: 120
};

describe( 'Earned time settings', () => {
    let extension;

    async function openBlocking( saved = {} ) {
        history.replaceState( null, '', '/#/blocking' );
        extension = createExtension( saved );
        const answer = chrome.runtime.sendMessage.getMockImplementation();
        chrome.runtime.sendMessage.mockImplementation( async message => ( message.type === 'getEarnedBalances'
            ? { success: true, balances: { fun: 90000 }, debts: { fun: 300000 } }
            : answer( message ) ) );
        document.body.innerHTML = BODY;
        await jest.isolateModulesAsync( async () => {
            await require( '../../src/main' ).ready;
        } );
        await settle();
    }

    const named = name => document.querySelector( `[aria-label="${name}"]` );
    const groupForm = () => named( 'Group' );
    const problem = () => [ ...document.querySelectorAll( '[role="alert"]:not([hidden])' ) ].map( element => element.textContent ).join();
    const prompt = () => [ ...document.querySelectorAll( '.prompt:not([hidden])' ) ].map( element => element.textContent ).join();
    const button = label => [ ...document.querySelectorAll( 'button' ) ].find( element => element.textContent === label );
    const sent = type => chrome.runtime.sendMessage.mock.calls.map( ( [ message ] ) => message ).filter( message => message.type === type );
    const savedGroups = () => extension.state.synced.earnedTimeGroups;

    async function click( element ) {
        element.click();
        await settle();
    }

    async function fillGroup( { name = 'Fun', earn = '', spend = '', rate } = {} ) {
        document.getElementById( 'group-name' ).value = name;
        if ( rate !== undefined ) document.getElementById( 'group-rate' ).value = rate;
        document.getElementById( 'earn-sites' ).value = earn;
        document.getElementById( 'spend-sites' ).value = spend;
        groupForm().dispatchEvent( new Event( 'submit', { cancelable: true, bubbles: true } ) );
        await settle();
    }

    async function blockSite( address ) {
        document.getElementById( 'site-address' ).value = address;
        document.getElementById( 'block-scope' ).value = 'section';
        document.querySelector( 'form' ).dispatchEvent( new Event( 'submit', { cancelable: true, bubbles: true } ) );
        await settle();
    }

    beforeEach( () => {
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        installCanvas();
        window.scrollTo = jest.fn();
    } );

    afterEach( () => {
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    it( 'should list groups with their balance and debt', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        const row = named( 'Earned time groups' ).children[ 0 ];
        expect( row.textContent ).toContain( 'Fun' );
        expect( row.textContent ).toContain( '1:30' );
        expect( row.textContent ).toContain( 'Owes 5:00' );
    } );

    it( 'should add a group', async () => {
        await openBlocking();
        await click( button( 'New group' ) );
        await fillGroup( { name: 'Books', earn: 'learn.example\nread.example/a', spend: 'youtube.com/watch' } );
        expect( savedGroups() ).toEqual( [ expect.objectContaining( {
            name: 'Books', earnSites: [ 'learn.example', 'read.example/a' ], spendSites: [ 'youtube.com/watch' ], earnMinutes: 1, spendMinutes: 1, expiryDays: 7, capMinutes: 120
        } ) ] );
        expect( groupForm().hidden ).toBe( true );
    } );

    it( 'should take the rate as a ratio or a factor', async () => {
        await openBlocking();
        await click( button( 'New group' ) );
        expect( document.getElementById( 'group-rate' ).value ).toBe( '1 : 1' );
        await fillGroup( { name: 'Half', earn: 'a.example', rate: '\u00d70.5' } );
        await click( button( 'New group' ) );
        await fillGroup( { name: 'Double', earn: 'b.example', rate: '2:1' } );
        expect( savedGroups().map( ( { name, earnMinutes, spendMinutes } ) => [ name, earnMinutes, spendMinutes ] ) )
            .toEqual( [ [ 'Half', 2, 1 ], [ 'Double', 2, 1 ] ] );
        expect( named( 'Earned time groups' ).textContent ).toContain( '2 : 1' );
    } );

    it( 'should refuse a rate it can\u2019t read', async () => {
        await openBlocking();
        await click( button( 'New group' ) );
        await fillGroup( { earn: 'a.example', rate: 'fast' } );
        expect( problem() ).toContain( 'Enter the rate as earn : spend' );
        expect( document.getElementById( 'group-rate' ).getAttribute( 'aria-invalid' ) ).toBe( 'true' );
        expect( savedGroups() ).toBeUndefined();
    } );

    it( 'should keep expiry and cap under More, and open it for a mistake there', async () => {
        await openBlocking();
        await click( button( 'New group' ) );
        const more = groupForm().querySelector( 'details' );
        expect( more.open ).toBe( false );
        expect( more.contains( document.getElementById( 'group-expiryDays' ) ) ).toBe( true );
        document.getElementById( 'group-capMinutes' ).value = '0';
        await fillGroup( { earn: 'a.example' } );
        expect( more.open ).toBe( true );
        expect( savedGroups() ).toBeUndefined();
    } );

    it( 'should refuse a site that is both an Earn site and a Spend site', async () => {
        await openBlocking();
        await click( button( 'New group' ) );
        await fillGroup( { earn: 'a.example', spend: 'a.example' } );
        expect( problem() ).toContain( 'can\u2019t be both an Earn site and a Spend site' );
        expect( savedGroups() ).toBeUndefined();
    } );

    it( 'should refuse an Earn site of another group, but allow its Spend sites', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( button( 'New group' ) );
        await fillGroup( { name: 'Other', earn: 'learn.example' } );
        expect( problem() ).toContain( 'learn.example is already an Earn site in Fun' );

        await fillGroup( { name: 'Other', earn: 'other.example', spend: 'youtube.com/watch' } );
        expect( savedGroups().map( group => group.name ) ).toEqual( [ 'Fun', 'Other' ] );
    } );

    it( 'should refuse what isn\u2019t an address', async () => {
        await openBlocking();
        await click( button( 'New group' ) );
        await fillGroup( { earn: 'two words' } );
        expect( problem() ).toContain( '\u201ctwo words\u201d isn\u2019t an address' );
    } );

    it( 'should save an overlapping block without asking', async () => {
        await openBlocking( { synced: { blockedUrls: [ 'youtube.com' ] } } );
        await click( button( 'New group' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch' } );
        expect( prompt() ).toBe( '' );
        expect( savedGroups() ).toHaveLength( 1 );
    } );

    it( 'should ask about a Spend site that is on the block list, and keep it hard-blocked', async () => {
        await openBlocking( { synced: { blockedUrls: [ 'youtube.com/watch' ] } } );
        await click( button( 'New group' ) );
        await fillGroup( { earn: 'learn.example', spend: 'www.youtube.com/watch' } );
        expect( prompt() ).toContain( 'is on the block list, which hard-blocks it' );

        await click( button( 'Keep it hard-blocked' ) );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [] );
        expect( extension.state.synced.blockedUrls ).toEqual( [ 'youtube.com/watch' ] );
    } );

    it( 'should wait before moving a site off the block list into a group', async () => {
        await openBlocking( { synced: { blockedUrls: [ 'youtube.com/watch' ] } } );
        await click( button( 'New group' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch' } );
        await click( button( 'Make it a Spend site' ) );
        expect( named( 'Earned time groups' ).textContent ).toContain( 'Adding in 60 s' );
        expect( sent( 'removeUrl' ) ).toEqual( [] );

        await click( named( 'Don\u2019t add Fun' ) );
        expect( named( 'Earned time groups' ).textContent ).toContain( 'No groups yet' );
        expect( savedGroups() ).toBeUndefined();
    } );

    it( 'should wait before a change that lets more time be spent, and apply a stricter one at once', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( named( 'Edit Fun' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch\nreddit.com' } );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [ 'youtube.com/watch', 'reddit.com' ] );

        await click( named( 'Edit Fun' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch' } );
        expect( named( 'Earned time groups' ).textContent ).toContain( 'Changes apply in' );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [ 'youtube.com/watch', 'reddit.com' ] );
    } );

    it( 'should confirm before deleting a group and its balance', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ { ...FUN, spendSites: [] } ] } } );
        const confirm = jest.spyOn( window, 'confirm' ).mockReturnValueOnce( false ).mockReturnValueOnce( true );

        await click( named( 'Delete Fun' ) );
        expect( confirm ).toHaveBeenCalledWith( 'Delete \u201cFun\u201d? Its balance of 1:30 will be discarded.' );
        expect( savedGroups() ).toHaveLength( 1 );

        await click( named( 'Delete Fun' ) );
        expect( savedGroups() ).toEqual( [] );
    } );

    describe( 'adding to the block list', () => {
        it( 'should ask before hard-blocking a Spend site, and keep it when asked', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await blockSite( 'https://www.youtube.com/watch' );
            expect( prompt() ).toContain( 'youtube.com/watch is a Spend site in Fun' );
            expect( sent( 'addUrl' ) ).toEqual( [] );
            expect( document.getElementById( 'site-address' ).getAttribute( 'aria-invalid' ) ).not.toBe( 'true' );
            expect( document.activeElement ).toBe( button( 'Hard-block it' ) );

            await click( button( 'Keep it a Spend site' ) );
            expect( sent( 'addUrl' ) ).toEqual( [] );
            expect( document.getElementById( 'site-address' ).value ).toBe( 'https://www.youtube.com/watch' );
        } );

        it( 'should hard-block it and take it out of its groups when asked', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await blockSite( 'youtube.com/watch' );
            await click( button( 'Hard-block it' ) );
            expect( sent( 'addUrl' ) ).toEqual( [ { type: 'addUrl', url: 'youtube.com/watch', replaceGroupSites: true } ] );
            expect( document.getElementById( 'site-address' ).value ).toBe( '' );
        } );

        it( 'should block an overlapping rule without asking', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await blockSite( 'youtube.com/shorts' );
            expect( prompt() ).toBe( '' );
            expect( sent( 'addUrl' ) ).toEqual( [ { type: 'addUrl', url: 'youtube.com/shorts', replaceGroupSites: false } ] );
        } );
    } );
} );
