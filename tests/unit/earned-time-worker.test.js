const { getBlockedPage, getReplacedTabs } = require( '../helpers/blocked-tabs' );

const MINUTE_MS = 60000;
const COURSE = 'https://learn.example/course/1';
const VIDEO = 'https://www.youtube.com/watch?v=1';
const SHORT = 'https://www.youtube.com/shorts/1';
const HOME = 'https://www.youtube.com/';
const REWRITTEN = `${VIDEO}&pp=ygU`;

describe( 'Earned time in the service worker', () => {
    let worker;
    let local;
    let sync;
    let session;
    let browser;

    const copy = value => JSON.parse( JSON.stringify( value ) );
    const settle = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };
    // `loadedUrl` is the address the page loaded with, which Chrome keeps as the sender's even after the page
    // changes its address in place.
    const report = ( url, activeMs, tabId = 4, miniPlayerMs = 0, loadedUrl = url ) => {
        browser.addresses[ tabId ] = url;
        return worker.handleMessage(
            { type: 'recordActivity', url: 'ignored', activeMs, miniPlayerMs }, { frameId: 0, url: loadedUrl, tab: { id: tabId, url } }
        );
    };
    const status = ( url, tabId ) => worker.handleMessage( { type: 'getBlockingStatus', url }, tabId ? { tab: { id: tabId } } : undefined );
    const confirm = tabId => worker.handleMessage( { type: 'confirmSpend' }, { tab: { id: tabId } } );
    const balanceOf = async url => ( await status( url ) ).earnedTime.balanceMs;
    const later = ms => jest.setSystemTime( Date.now() + ms );
    const listenerOf = target => target.addListener.mock.calls.at( -1 )[ 0 ];

    function setGroups( groups, blockedUrls = [] ) {
        sync = { earnedTimeGroups: groups, blockedUrls };
    }

    // `front` is the active tab of the focused window, or null when no browser window has focus.
    function bringToFront( tabId ) {
        browser.front = tabId;
    }

    async function switchTo( tabId ) {
        bringToFront( tabId );
        listenerOf( chrome.tabs.onActivated )( { tabId, windowId: 1 } );
        await settle();
    }

    beforeEach( async () => {
        jest.useFakeTimers();
        jest.setSystemTime( new Date( 2026, 0, 1, 12, 0 ) );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        local = {};
        session = {};
        browser = { front: 4, addresses: {} };
        setGroups( [
            { id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] }
        ], [ 'youtube.com' ] );
        chrome.storage.local.get.mockImplementation( async () => copy( local ) );
        chrome.storage.local.set.mockImplementation( async changes => { Object.assign( local, copy( changes ) ); } );
        chrome.storage.session.get.mockImplementation( async () => copy( session ) );
        chrome.storage.session.set.mockImplementation( async changes => { Object.assign( session, copy( changes ) ); } );
        chrome.storage.sync.get.mockImplementation( async () => copy( sync ) );
        chrome.storage.sync.set.mockImplementation( async changes => { Object.assign( sync, copy( changes ) ); } );
        chrome.windows.getAll.mockImplementation( async () => [ { id: 1, focused: browser.front !== null } ] );
        chrome.tabs.query.mockImplementation( async query => ( query.active && browser.front !== null ? [ { id: browser.front } ] : [] ) );
        chrome.tabs.get.mockImplementation( async id => ( { id, url: browser.addresses[ id ] ?? 'https://other.example/' } ) );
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

    describe( 'what counts', () => {
        it( 'should earn on an Earn site in front, and say how much the group holds', async () => {
            const result = await report( COURSE, 5000 );
            expect( result ).toEqual( {
                success: true, role: 'earn', remainingMs: null, balanceMs: 5000, groups: [ { name: 'Fun', balanceMs: 5000, loanMs: 0 } ], rate: 1
            } );
        } );

        it( 'should raise a balance below zero through zero on an Earn site', async () => {
            local = { earnedTime: { fun: { buckets: [], owedMs: 8000, loanMs: 0 } } };
            expect( await report( COURSE, 5000 ) ).toMatchObject( { balanceMs: -3000 } );
            later( 5000 );
            expect( await report( COURSE, 5000 ) ).toMatchObject( { balanceMs: 2000 } );
            expect( ( await status( COURSE ) ).earnedTime ).toMatchObject( { balanceMs: 2000 } );
        } );

        it( 'should read a balance saved with a debt beside it as one figure, keeping it on the next change', async () => {
            local = { earnedTime: { fun: { buckets: [ [ Date.now(), 265000 ] ], debtMs: 26000 } } };
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: 239000, isOut: false } );
            await report( COURSE, 1000 );
            expect( local.earnedTime.fun ).toMatchObject( { owedMs: 0, loanMs: 0 } );
            expect( local.earnedTime.fun.debtMs ).toBeUndefined();
            expect( await balanceOf( VIDEO ) ).toBe( 240000 );
        } );

        it( 'should lock Spend sites after a migrated debt that time can\u2019t cover, with no borrowing', async () => {
            local = { earnedTime: { fun: { buckets: [ [ Date.now(), 60000 ] ], debtMs: 240000 } } };
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: -180000, isOut: true, lenderId: null, borrowMinutes: [] } );
        } );

        it( 'should not earn in a tab that isn\u2019t in front', async () => {
            bringToFront( 9 );
            await report( COURSE, 5000 );
            expect( await balanceOf( VIDEO ) ).toBe( 0 );
        } );

        it( 'should not earn while no browser window has focus', async () => {
            bringToFront( null );
            await report( COURSE, 5000 );
            expect( await balanceOf( VIDEO ) ).toBe( 0 );
        } );

        it( 'should count a video in the mini player from a tab in the back', async () => {
            bringToFront( 9 );
            await report( COURSE, 5000, 4, 3000 );
            expect( await balanceOf( VIDEO ) ).toBe( 3000 );
        } );

        it( 'should count a late report up to the moment its tab left the front', async () => {
            await report( COURSE, 1000 );
            later( 3000 );
            await switchTo( 9 );
            later( 2000 );
            await report( COURSE, 5000 );
            expect( await balanceOf( VIDEO ) ).toBe( 1000 + 3000 );
        } );

        it( 'should use the page the report came from, not the one it names', async () => {
            await worker.handleMessage( { type: 'recordActivity', url: COURSE, activeMs: 5000 }, { url: 'https://other.example/', tab: { id: 4 } } );
            expect( await balanceOf( VIDEO ) ).toBe( 0 );
        } );

        it.each( [ -1, Number.NaN ] )( 'should reject a report of %s', async activeMs => {
            expect( ( await report( COURSE, activeMs ) ).success ).toBe( false );
        } );

        it( 'should reject more mini player time than active time', async () => {
            expect( ( await report( COURSE, 1000, 4, 2000 ) ).success ).toBe( false );
        } );

        it( 'should count no more than 30 seconds from one report', async () => {
            await report( COURSE, 10 * MINUTE_MS );
            expect( await balanceOf( VIDEO ) ).toBe( 30000 );
        } );

        it( 'should count seconds once when two tabs report them', async () => {
            await report( COURSE, 5000, 4 );
            later( 1000 );
            await report( COURSE, 5000, 5, 5000 );
            expect( await balanceOf( VIDEO ) ).toBe( 6000 );
        } );

        it( 'should change nothing for an empty report, so the page can read its balance', async () => {
            await report( COURSE, 5000 );
            later( 1000 );
            expect( ( await report( COURSE, 0 ) ).balanceMs ).toBe( 5000 );
            later( 1000 );
            await report( COURSE, 5000 );
            expect( await balanceOf( VIDEO ) ).toBe( 7000 );
        } );
    } );

    describe( 'spending', () => {
        beforeEach( async () => {
            await report( COURSE, 20000 );
            later( 60000 );
            await confirm( 4 );
        } );

        it( 'should spend in a tab where Continue was pressed', async () => {
            expect( await report( VIDEO, 3000 ) ).toEqual(
                { success: true, role: 'spend', remainingMs: 17000, balanceMs: 17000, groups: [ { name: 'Fun', balanceMs: 17000, loanMs: 0 } ] }
            );
        } );

        it( 'should spend nothing in another tab, and ask there instead', async () => {
            bringToFront( 7 );
            const result = await report( VIDEO, 3000, 7 );
            expect( result ).toMatchObject( { role: 'spend', isAsking: true, remainingMs: 20000 } );
            expect( await balanceOf( VIDEO ) ).toBe( 20000 );
            expect( getReplacedTabs() ).toEqual( [] );
        } );

        it( 'should not spend in a tab in the back, even with sound', async () => {
            await report( VIDEO, 0 );
            await switchTo( 9 );
            later( 5000 );
            await report( VIDEO, 3000 );
            expect( await balanceOf( VIDEO ) ).toBe( 20000 );
        } );

        it( 'should earn nothing while a Spend site is in use at the same moment', async () => {
            later( 60000 );
            await report( COURSE, 5000, 5, 5000 );
            await report( VIDEO, 5000, 4 );
            expect( await balanceOf( VIDEO ) ).toBe( 15000 );

            later( 1000 );
            await report( VIDEO, 1000, 4 );
            await report( COURSE, 5000, 5, 5000 );
            expect( await balanceOf( VIDEO ) ).toBe( 14000 );
        } );

        it( 'should block a Spend site tab when its balance runs out', async () => {
            await report( VIDEO, 25000, 4 );
            expect( getReplacedTabs() ).toEqual( [ [ 4, getBlockedPage( VIDEO ) ] ] );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { isOut: true, lenderId: 'fun' } );
        } );

        it( 'should block at 0:00, offering to borrow, after the page changed its address in place', async () => {
            const result = await report( REWRITTEN, 25000, 4, 0, VIDEO );
            expect( result ).toMatchObject( { remainingMs: 0, balanceMs: 0 } );
            expect( getReplacedTabs() ).toEqual( [ [ 4, getBlockedPage( REWRITTEN ) ] ] );
            expect( ( await status( REWRITTEN ) ).earnedTime ).toMatchObject( { balanceMs: 0, isOut: true, lenderId: 'fun', borrowMinutes: [ 5, 10 ] } );
        } );

        it( 'should not block a tab that left Spend sites before its last report was counted', async () => {
            browser.addresses[ 4 ] = COURSE;
            await worker.handleMessage(
                { type: 'recordActivity', url: VIDEO, activeMs: 25000 }, { frameId: 0, url: VIDEO, tab: { id: 4, url: VIDEO } }
            );
            expect( getReplacedTabs() ).toEqual( [] );
            expect( chrome.tabs.update ).not.toHaveBeenCalled();
        } );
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
        later( 1000 );
        await report( 'https://read.example/', 5000 );
        later( 60000 );
        await confirm( 4 );

        const result = await report( VIDEO, 6000 );

        expect( result.groups ).toEqual( [ { name: 'Week', balanceMs: 4000, loanMs: 0 }, { name: 'Day', balanceMs: 0, loanMs: 0 } ] );
        expect( getReplacedTabs() ).toEqual( [] );
    } );

    describe( 'asking before spending', () => {
        const start = ( url, tabId = 4 ) => worker.handleNavigationStart( { frameId: 0, tabId, url } );
        const arrive = ( url, tabId = 4 ) => worker.handleNavigation( { frameId: 0, tabId, url } );
        const askedTabs = () => chrome.tabs.update.mock.calls.map( ( [ tabId, { url } ] ) => [ tabId, url ] );

        beforeEach( async () => {
            await report( COURSE, 20000 );
            chrome.tabs.update.mockClear();
        } );

        const isAsking = async ( url, tabId = 4 ) => ( await report( url, 0, tabId ) ).isAsking === true;

        it( 'should ask on the page, without leaving it, when a tab opens a Spend site with time left', async () => {
            await start( VIDEO );
            await arrive( VIDEO );
            expect( askedTabs() ).toEqual( [] );
            expect( getReplacedTabs() ).toEqual( [] );
            expect( await report( VIDEO, 0 ) ).toMatchObject( { isAsking: true, remainingMs: 20000, groups: [ { name: 'Fun', balanceMs: 20000 } ] } );
        } );

        it( 'should not ask again while the tab moves between Spend pages', async () => {
            await confirm( 4 );
            await arrive( VIDEO );
            await start( 'https://www.youtube.com/watch?v=2' );
            await arrive( 'https://www.youtube.com/watch?v=3' );
            expect( await isAsking( 'https://www.youtube.com/watch?v=3' ) ).toBe( false );
        } );

        it( 'should ask again after the tab leaves Spend sites', async () => {
            await confirm( 4 );
            await arrive( 'https://learn.example/course/2' );
            await arrive( VIDEO );
            expect( await isAsking( VIDEO ) ).toBe( true );
        } );

        it( 'should ask when a page moves to a Spend page without loading', async () => {
            setGroups( sync.earnedTimeGroups, [] );
            await confirm( 4 );
            await arrive( HOME );
            await arrive( VIDEO );
            expect( await isAsking( VIDEO ) ).toBe( true );
        } );

        it( 'should keep asking only in the tab that pressed Continue', async () => {
            await confirm( 4 );
            expect( await isAsking( VIDEO, 8 ) ).toBe( true );
            expect( await isAsking( VIDEO, 4 ) ).toBe( false );
        } );

        it( 'should go back in the tab whose page asked', async () => {
            await worker.handleMessage( { type: 'goBack' }, { tab: { id: 4 } } );
            expect( chrome.tabs.goBack ).toHaveBeenCalledWith( 4 );
        } );

        it( 'should forget a closed tab', async () => {
            await confirm( 4 );
            listenerOf( chrome.tabs.onRemoved )( 4 );
            await settle();
            expect( session.earnedTimeSpendTabs ).toEqual( [] );
        } );

        it( 'should show the block page instead of asking at zero', async () => {
            setGroups( [ { id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] } ] );
            local = {};
            await start( VIDEO );
            expect( askedTabs() ).toEqual( [ [ 4, getBlockedPage( VIDEO ) ] ] );
            expect( ( await status( VIDEO, 4 ) ).earnedTime.isOut ).toBe( true );
        } );

        it( 'should not ask for an Earn site or a page outside every group', async () => {
            expect( await isAsking( COURSE ) ).toBe( false );
            expect( await isAsking( 'https://example.com/' ) ).toBe( false );
        } );
    } );

    describe( 'borrowing', () => {
        const borrow = ( minutes, url = VIDEO, tabId = 4 ) => worker.handleMessage( { type: 'borrowEarnedTime', url, minutes }, { tab: { id: tabId } } );

        async function spendFor( ms, url = VIDEO, loadedUrl = url ) {
            for ( let spent = 0; spent < ms; spent += 30000 ) {
                later( 30000 );
                await report( url, Math.min( 30000, ms - spent ), 4, 0, loadedUrl );
            }
        }

        it.each( [ 5, 10 ] )( 'should block at \u2212%i:00 after the page changed its address in place', async minutes => {
            await borrow( minutes );
            await confirm( 4 );
            await spendFor( minutes * MINUTE_MS, REWRITTEN, VIDEO );
            expect( getReplacedTabs() ).toEqual( [ [ 4, getBlockedPage( REWRITTEN ) ] ] );
            expect( ( await status( REWRITTEN ) ).earnedTime ).toMatchObject( { balanceMs: -minutes * MINUTE_MS, isOut: true } );
        } );

        it( 'should block a site in two groups once both are spent, after the page changed its address in place', async () => {
            setGroups( [
                { id: 'a', name: 'A', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] },
                { id: 'b', name: 'B', earnSites: [ 'read.example' ], spendSites: [ 'youtube.com/watch' ] }
            ] );
            await report( COURSE, 3000 );
            later( 1000 );
            await report( 'https://read.example/', 3000 );
            later( 60000 );
            await confirm( 4 );

            await report( REWRITTEN, 3000, 4, 0, VIDEO );
            expect( getReplacedTabs() ).toEqual( [] );
            later( 3000 );
            await report( REWRITTEN, 3000, 4, 0, VIDEO );

            expect( getReplacedTabs() ).toEqual( [ [ 4, getBlockedPage( REWRITTEN ) ] ] );
            expect( ( await status( REWRITTEN ) ).earnedTime ).toMatchObject( { isOut: true, lenderId: 'a' } );
        } );

        it( 'should offer 5 or 10 min at exactly 0:00, add no time, and still ask before spending', async () => {
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { isOut: true, lenderId: 'fun', borrowMinutes: [ 5, 10 ] } );
            expect( await borrow( 10 ) ).toEqual( { success: true, groupName: 'Fun' } );
            expect( ( await status( VIDEO, 4 ) ).earnedTime ).toMatchObject( { balanceMs: 0, isOut: false, groups: [ { loanMs: 10 * MINUTE_MS } ] } );
            expect( await report( VIDEO, 3000 ) ).toMatchObject( { isAsking: true, remainingMs: 10 * MINUTE_MS, balanceMs: 0 } );
            await confirm( 4 );
            later( 3000 );
            expect( await report( VIDEO, 3000 ) ).toMatchObject( { remainingMs: 10 * MINUTE_MS - 3000, balanceMs: -3000 } );
        } );

        describe( 'a blocked tab left open while time is earned back', () => {
            const restartWorker = async () => {
                worker.stopBadgeUpdate();
                worker.stopBypassExpirationChecker();
                jest.isolateModules( () => {
                    worker = require( '../../src/service-worker' );
                } );
                await settle();
            };

            async function earnInAnotherTab( ms ) {
                await switchTo( 5 );
                for ( let earned = 0; earned < ms; earned += 30000 ) {
                    later( 30000 );
                    await report( COURSE, 30000, 5 );
                }
            }

            beforeEach( async () => {
                await borrow( 10 );
                await confirm( 4 );
                await spendFor( 10 * MINUTE_MS );
                expect( getReplacedTabs() ).toEqual( [ [ 4, getBlockedPage( VIDEO ) ] ] );
                browser.addresses[ 4 ] = getBlockedPage( VIDEO );
                await worker.handleNavigation( { frameId: 0, tabId: 4, url: getBlockedPage( VIDEO ), transitionType: 'link' } );
                chrome.scripting.executeScript.mockClear();
                chrome.tabs.update.mockClear();
            } );

            it.each( [
                [ 'as it is', async () => { } ],
                [ 'after the service worker restarts', restartWorker ]
            ] )( 'should leave the tab alone past 0:00, then ask once it is opened again (%s)', async ( _, between ) => {
                await between();
                await earnInAnotherTab( 11 * MINUTE_MS );
                expect( ( await status( VIDEO, 4 ) ).earnedTime ).toMatchObject( { balanceMs: MINUTE_MS, remainingMs: MINUTE_MS, isOut: false } );
                expect( chrome.tabs.update ).not.toHaveBeenCalled();
                expect( chrome.scripting.executeScript ).not.toHaveBeenCalled();

                // Even if the site were showing in the back, it would spend nothing.
                browser.addresses[ 4 ] = VIDEO;
                later( 5000 );
                expect( await report( VIDEO, 5000, 4 ) ).toMatchObject( { isAsking: true } );
                expect( await balanceOf( VIDEO ) ).toBe( MINUTE_MS );

                // He goes to the tab and clicks Open: the site asks, and nothing is spent until Continue.
                await switchTo( 4 );
                await worker.handleNavigation( { frameId: 0, tabId: 4, url: VIDEO, transitionType: 'link' } );
                later( 5000 );
                expect( await report( VIDEO, 5000, 4 ) ).toMatchObject( { isAsking: true, remainingMs: MINUTE_MS } );
                expect( await balanceOf( VIDEO ) ).toBe( MINUTE_MS );

                await confirm( 4 );
                later( 5000 );
                expect( await report( VIDEO, 5000, 4 ) ).toMatchObject( { remainingMs: MINUTE_MS - 5000 } );
                expect( getReplacedTabs() ).toEqual( [] );
            } );
        } );

        it( 'should ask again after a reload', async () => {
            await report( COURSE, 20000 );
            later( 60000 );
            await confirm( 4 );
            await worker.handleNavigation( { frameId: 0, tabId: 4, url: VIDEO, transitionType: 'reload' } );
            expect( await report( VIDEO, 3000 ) ).toMatchObject( { isAsking: true, remainingMs: 20000 } );
        } );

        it( 'should spend below zero down to the loan, then block with nothing more to borrow', async () => {
            await borrow( 10 );
            await confirm( 4 );
            await spendFor( 3 * MINUTE_MS );
            expect( await report( VIDEO, 0 ) ).toMatchObject( { balanceMs: -3 * MINUTE_MS, remainingMs: 7 * MINUTE_MS } );
            await spendFor( 7 * MINUTE_MS );
            expect( getReplacedTabs() ).toEqual( [ [ 4, getBlockedPage( VIDEO ) ] ] );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: -10 * MINUTE_MS, isOut: true, lenderId: null, borrowMinutes: [] } );
            expect( ( await borrow( 5 ) ).success ).toBe( false );
        } );

        it( 'should top a used-up 5 min loan up by 5, to \u221210:00 at most', async () => {
            await borrow( 5 );
            await confirm( 4 );
            await spendFor( 5 * MINUTE_MS );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: -5 * MINUTE_MS, isOut: true, borrowMinutes: [ 5 ] } );
            expect( ( await borrow( 10 ) ).success ).toBe( false );
            expect( ( await borrow( 5 ) ).success ).toBe( true );
            await confirm( 4 );
            await spendFor( 5 * MINUTE_MS );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: -10 * MINUTE_MS, isOut: true, borrowMinutes: [] } );
        } );

        it( 'should close the loan at the first earning below zero, locking Spend sites until back to 0:00', async () => {
            await borrow( 5 );
            await confirm( 4 );
            await spendFor( MINUTE_MS );
            later( 60000 );
            await report( COURSE, 30000 );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: -30000, isOut: true, lenderId: null, groups: [ { loanMs: 0 } ] } );
            expect( ( await borrow( 5 ) ).success ).toBe( false );
            later( 30000 );
            await report( COURSE, 30000 );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { balanceMs: 0, isOut: true, borrowMinutes: [ 5, 10 ] } );
        } );

        it( 'should never lend with time above zero', async () => {
            await report( COURSE, 5000 );
            expect( ( await status( VIDEO ) ).earnedTime ).toMatchObject( { isOut: false, lenderId: null } );
            expect( ( await borrow( 5 ) ).success ).toBe( false );
        } );

        it( 'should refuse amounts it doesn\u2019t offer', async () => {
            expect( ( await borrow( 60 ) ).success ).toBe( false );
            expect( ( await borrow( 10, 'https://example.com' ) ).success ).toBe( false );
        } );

        it( 'should borrow from the first group in the settings at exactly 0:00 with no open loan', async () => {
            setGroups( [
                { id: 'a', name: 'A', spendSites: [ 'youtube.com/watch' ] },
                { id: 'b', name: 'B', spendSites: [ 'youtube.com/watch' ] }
            ] );
            local = { earnedTime: { a: { buckets: [], owedMs: 1000, loanMs: 0 } } };
            expect( ( await borrow( 5 ) ).groupName ).toBe( 'B' );
            local = {};
            expect( ( await borrow( 5 ) ).groupName ).toBe( 'A' );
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
