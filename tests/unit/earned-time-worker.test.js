const { getBlockedPage, getReplacedTabs } = require( '../helpers/blocked-tabs' );

const MINUTE_MS = 60000;
const COURSE = 'https://learn.example/course/1';
const VIDEO = 'https://www.youtube.com/watch?v=1';
const SHORT = 'https://www.youtube.com/shorts/1';

describe( 'Earned time in the service worker', () => {
    let worker;
    let local;
    let sync;

    const copy = value => JSON.parse( JSON.stringify( value ) );
    const settle = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };
    const report = ( url, activeMs, tabId = 4 ) => worker.handleMessage(
        { type: 'recordActivity', url: 'ignored', activeMs }, { url, tab: { id: tabId } }
    );
    const status = url => worker.handleMessage( { type: 'getBlockingStatus', url } );
    const later = ms => jest.setSystemTime( Date.now() + ms );

    function setGroups( groups, blockedUrls = [] ) {
        sync = { earnedTimeGroups: groups, blockedUrls };
    }

    beforeEach( async () => {
        jest.useFakeTimers();
        jest.setSystemTime( new Date( 2026, 0, 1, 12, 0 ) );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        local = {};
        setGroups( [
            { id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] }
        ], [ 'youtube.com' ] );
        chrome.storage.local.get.mockImplementation( async () => copy( local ) );
        chrome.storage.local.set.mockImplementation( async changes => { Object.assign( local, copy( changes ) ); } );
        chrome.storage.sync.get.mockImplementation( async () => copy( sync ) );
        chrome.storage.sync.set.mockImplementation( async changes => { Object.assign( sync, copy( changes ) ); } );
        chrome.tabs.query.mockResolvedValue( [] );
        jest.isolateModules( () => {
            worker = require( '../../src/service-worker' );
        } );
        await settle();
        chrome.scripting.executeScript.mockClear();
    } );

    afterEach( () => {
        worker?.stopBadgeUpdate();
        worker?.stopBypassExpirationChecker();
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    it( 'should earn on an Earn site and spend on a Spend site', async () => {
        await report( COURSE, 5000 );
        expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { role: 'spend', balanceMs: 5000, isOut: false } );

        later( 60000 );
        const result = await report( VIDEO, 3000 );

        expect( result ).toEqual( { success: true, remainingMs: 2000, groups: [ { name: 'Fun', balanceMs: 2000 } ] } );
    } );

    it( 'should use the page the report came from, not the one it names', async () => {
        await worker.handleMessage( { type: 'recordActivity', url: COURSE, activeMs: 5000 }, { url: 'https://other.example/', tab: { id: 4 } } );
        expect( ( await status( VIDEO ) ).earnedTime.balanceMs ).toBe( 0 );
    } );

    it( 'should reject reports that are not valid', async () => {
        expect( ( await report( COURSE, -1 ) ).success ).toBe( false );
        expect( ( await report( COURSE, Number.NaN ) ).success ).toBe( false );
    } );

    it( 'should count no more than 30 seconds from one report', async () => {
        await report( COURSE, 10 * MINUTE_MS );
        expect( ( await status( VIDEO ) ).earnedTime.balanceMs ).toBe( 30000 );
    } );

    it( 'should count seconds once when two tabs report them', async () => {
        await report( COURSE, 5000, 1 );
        later( 1000 );
        await report( COURSE, 5000, 2 );
        expect( ( await status( VIDEO ) ).earnedTime.balanceMs ).toBe( 6000 );
    } );

    it( 'should earn nothing while a Spend site is in use at the same moment', async () => {
        await report( COURSE, 20000 );
        later( 60000 );
        await report( COURSE, 5000, 1 );
        await report( VIDEO, 5000, 2 );
        expect( ( await status( VIDEO ) ).earnedTime.balanceMs ).toBe( 15000 );

        later( 1000 );
        await report( VIDEO, 1000, 2 );
        await report( COURSE, 5000, 1 );
        expect( ( await status( VIDEO ) ).earnedTime.balanceMs ).toBe( 14000 );
    } );

    it( 'should block a Spend site tab when its balance runs out', async () => {
        await report( COURSE, 2000 );
        later( 60000 );
        const result = await report( VIDEO, 5000, 7 );

        expect( result.remainingMs ).toBe( 0 );
        expect( getReplacedTabs() ).toEqual( [ [ 7, getBlockedPage( VIDEO ) ] ] );
        expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { isOut: true, lenderId: 'fun' } );
    } );

    it( 'should let the most specific rule decide between the block list and a Spend site', async () => {
        await report( COURSE, 5000 );
        const video = await status( VIDEO );
        expect( video.matches ).toEqual( [] );
        expect( video.earnedTime.role ).toBe( 'spend' );

        const short = await status( SHORT );
        expect( short.matches ).toEqual( [ 'youtube.com' ] );
        expect( short.earnedTime ).toBeNull();
        expect( ( await report( SHORT, 5000 ) ).remainingMs ).toBeNull();
    } );

    it( 'should keep a hard block on another part of the site alongside a Spend site', async () => {
        setGroups( [ { id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] } ], [ 'youtube.com/shorts' ] );
        expect( ( await status( SHORT ) ).inForce ).toEqual( [ 'youtube.com/shorts' ] );
        expect( ( await status( VIDEO ) ).earnedTime.isOut ).toBe( true );
    } );

    it( 'should spend from the group that expires soonest, and block only when all are empty', async () => {
        setGroups( [
            { id: 'week', name: 'Week', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ], expiryDays: 7 },
            { id: 'day', name: 'Day', earnSites: [ 'read.example' ], spendSites: [ 'youtube.com/watch' ], expiryDays: 1 }
        ] );
        await report( COURSE, 5000 );
        await report( 'https://read.example/', 5000, 5 );
        later( 60000 );

        const result = await report( VIDEO, 6000 );

        expect( result.groups ).toEqual( [ { name: 'Week', balanceMs: 4000 }, { name: 'Day', balanceMs: 0 } ] );
        expect( getReplacedTabs() ).toEqual( [] );
    } );

    describe( 'borrowing', () => {
        const borrow = ( minutes, url = VIDEO ) => worker.handleMessage( { type: 'borrowEarnedTime', url, minutes } );

        it( 'should lend once and pay it back first from earnings', async () => {
            expect( await borrow( 10 ) ).toEqual( { success: true, groupName: 'Fun' } );
            const lent = ( await status( VIDEO ) ).earnedTime;
            expect( lent ).toMatchObject( { balanceMs: 10 * MINUTE_MS, isOut: false } );
            expect( lent.groups[ 0 ].debtMs ).toBe( 10 * MINUTE_MS );

            await report( VIDEO, 30000 );
            expect( ( await borrow( 5 ) ).success ).toBe( false );

            later( 60000 );
            await report( COURSE, 30000 );
            expect( ( await status( VIDEO ) ).earnedTime.groups[ 0 ].debtMs ).toBe( 9.5 * MINUTE_MS );
        } );

        it( 'should refuse while there is time left, or another loan', async () => {
            await report( COURSE, 5000 );
            expect( ( await borrow( 5 ) ).success ).toBe( false );
        } );

        it( 'should refuse amounts it doesn\u2019t offer', async () => {
            expect( ( await borrow( 60 ) ).success ).toBe( false );
            expect( ( await borrow( 10, 'https://example.com' ) ).success ).toBe( false );
        } );

        it( 'should borrow from the first group in the settings that owes nothing', async () => {
            setGroups( [
                { id: 'a', name: 'A', spendSites: [ 'youtube.com/watch' ] },
                { id: 'b', name: 'B', spendSites: [ 'youtube.com/watch' ] }
            ] );
            expect( ( await borrow( 5 ) ).groupName ).toBe( 'A' );
            await report( VIDEO, 30000 );
            later( 300000 );
            await report( VIDEO, 30000 );
            for ( let step = 0; step < 10; step++ ) {
                later( 30000 );
                await report( VIDEO, 30000 );
            }
            expect( ( await borrow( 5 ) ).groupName ).toBe( 'B' );
        } );
    } );

    describe( 'adding to the block list', () => {
        const add = ( url, replaceGroupSites ) => worker.handleMessage( { type: 'addUrl', url, replaceGroupSites } );

        it( 'should refuse the same rule as a group site unless asked to replace it', async () => {
            const result = await add( 'www.youtube.com/watch' );
            expect( result.success ).toBe( false );
            expect( result.groupSites ).toHaveLength( 1 );
            expect( sync.blockedUrls ).toEqual( [ 'youtube.com' ] );

            expect( ( await add( 'www.youtube.com/watch', true ) ).success ).toBe( true );
            expect( sync.blockedUrls ).toContain( 'www.youtube.com/watch' );
            expect( sync.earnedTimeGroups[ 0 ].spendSites ).toEqual( [] );
        } );

        it( 'should add an overlapping rule without asking', async () => {
            expect( ( await add( 'learn.example/feed' ) ).success ).toBe( true );
            expect( sync.earnedTimeGroups[ 0 ].earnSites ).toEqual( [ 'learn.example' ] );
        } );
    } );
} );
