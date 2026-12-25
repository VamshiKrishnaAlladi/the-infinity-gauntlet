const { getBlockedPage, getReplacedTabs } = require( '../helpers/blocked-tabs' );

const VIDEO = 'https://video.example/watch';
const BLOCKED_VIDEO = getBlockedPage( VIDEO );
const ENTRY_KEY = 'entry:video.example';

describe( 'Allowed time across restarts', () => {
    let worker;
    let local;

    const copy = value => JSON.parse( JSON.stringify( value ) );
    const settle = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };
    const getBypass = async () => ( await worker.handleMessage( { type: 'getBlockingStatus', url: VIDEO } ) ).bypass;
    const allow = ( minutes, url = VIDEO ) => worker.handleMessage( { type: 'addBypass', url, minutes } );
    const ringAlarm = async name => {
        for ( const [ listener ] of chrome.alarms.onAlarm.addListener.mock.calls ) await listener( { name } );
    };

    function stopWorker() {
        worker?.stopBadgeUpdate();
        worker?.stopBypassExpirationChecker();
    }

    async function startWorker() {
        stopWorker();
        chrome.alarms.onAlarm.addListener.mockClear();
        jest.isolateModules( () => {
            worker = require( '../../src/service-worker' );
        } );
        await settle();
    }

    beforeEach( async () => {
        jest.useFakeTimers();
        jest.setSystemTime( new Date( 2026, 0, 1, 12, 0 ) );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        local = {};
        chrome.storage.local.get.mockImplementation( async () => copy( local ) );
        chrome.storage.local.set.mockImplementation( async changes => { Object.assign( local, copy( changes ) ); } );
        chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'video.example', 'other.example' ] } );
        chrome.tabs.query.mockResolvedValue( [ { id: 9, url: VIDEO } ] );
        await startWorker();
        chrome.scripting.executeScript.mockClear();
    } );

    afterEach( () => {
        stopWorker();
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    it( 'should keep the same end time after a restart, with the badge running again', async () => {
        await allow( 15 );
        const before = await getBypass();
        jest.setSystemTime( Date.now() + 120000 );
        chrome.action.setBadgeText.mockClear();

        await startWorker();

        expect( await getBypass() ).toEqual( before );
        expect( getReplacedTabs() ).toEqual( [] );
        expect( chrome.action.setBadgeText ).toHaveBeenLastCalledWith( { text: '13:00' } );
        expect( chrome.alarms.create ).toHaveBeenLastCalledWith( 'end-allowed-time', { when: before.expiresAt } );
    } );

    it( 'should block open tabs on start when the time ran out while the browser was closed', async () => {
        await allow( 15 );
        jest.setSystemTime( Date.now() + 900001 );

        await startWorker();

        expect( getReplacedTabs() ).toEqual( [ [ 9, getBlockedPage( VIDEO, '&ended=900' ) ] ] );
        expect( await getBypass() ).toBeNull();
        expect( local.allowedUntil ).toEqual( {} );
    } );

    it( 'should block a page that loads before the saved time has been read', async () => {
        await allow( 15 );
        let finishReading;
        chrome.storage.local.get.mockReturnValue( new Promise( resolve => { finishReading = resolve; } ) );
        await startWorker();

        const navigation = worker.handleNavigation( { frameId: 0, tabId: 9, url: VIDEO } );
        await settle();
        expect( getReplacedTabs() ).toEqual( [] );

        finishReading( {} );
        await navigation;
        expect( getReplacedTabs() ).toEqual( [ [ 9, BLOCKED_VIDEO ] ] );
    } );

    it( 'should end access when the alarm rings', async () => {
        await allow( 5 );
        jest.setSystemTime( Date.now() + 300000 );

        await ringAlarm( 'something-else' );
        expect( getReplacedTabs() ).toEqual( [] );

        await ringAlarm( 'end-allowed-time' );
        expect( getReplacedTabs() ).toEqual( [ [ 9, getBlockedPage( VIDEO, '&ended=300' ) ] ] );
        expect( chrome.alarms.clear ).toHaveBeenLastCalledWith( 'end-allowed-time' );
    } );

    it( 'should still block open tabs when another page was visited just after the time ran out', async () => {
        await allow( 5 );
        jest.setSystemTime( Date.now() + 300000 );
        await worker.handleNavigation( { frameId: 0, tabId: 3, url: 'https://news.example/' } );

        await ringAlarm( 'end-allowed-time' );

        expect( getReplacedTabs() ).toEqual( [ [ 9, getBlockedPage( VIDEO, '&ended=300' ) ] ] );
    } );

    it( 'should set the alarm for whichever site ends first', async () => {
        await allow( 15 );
        await allow( 5, 'https://other.example/' );
        expect( chrome.alarms.create ).toHaveBeenLastCalledWith( 'end-allowed-time', { when: Date.now() + 300000 } );
    } );

    it( 'should not bring back access that was ended early', async () => {
        await allow( 15 );
        await worker.handleMessage( { type: 'endBypass', url: VIDEO } );
        await startWorker();
        expect( await getBypass() ).toBeNull();
    } );

    it( 'should keep blocking when the saved time is damaged or cannot be read', async () => {
        local.allowedUntil = { [ ENTRY_KEY ]: { entry: 'video.example', expiresAt: 'soon' } };
        await startWorker();
        expect( await getBypass() ).toBeNull();

        chrome.storage.local.get.mockRejectedValue( new Error( 'Storage unavailable' ) );
        await startWorker();
        expect( await getBypass() ).toBeNull();
    } );

    it( 'should keep time that an earlier version allowed for a hostname', async () => {
        const allowance = { expiresAt: Date.now() + 200000, durationMs: 420000 };
        local.allowedUntil = { 'video.example': allowance };
        await startWorker();

        expect( await getBypass() ).toEqual( { entry: 'video.example', ...allowance } );
        expect( Object.keys( local.allowedUntil ) ).toEqual( [ ENTRY_KEY ] );
        expect( getReplacedTabs() ).toEqual( [] );
    } );

    describe( 'when the clock is set back', () => {
        it( 'should end access after the same time as before', async () => {
            await allow( 5 );
            jest.advanceTimersByTime( 60000 );
            await settle();
            jest.setSystemTime( Date.now() - 3600000 );
            jest.advanceTimersByTime( 1000 );
            await settle();
            expect( ( await getBypass() ).expiresAt - Date.now() ).toBe( 239000 );
        } );

        it( 'should leave the end alone when the clock is set forward', async () => {
            await allow( 15 );
            jest.advanceTimersByTime( 1000 );
            await settle();
            const { expiresAt } = await getBypass();
            jest.setSystemTime( Date.now() + 60000 );
            jest.advanceTimersByTime( 1000 );
            await settle();
            expect( ( await getBypass() ).expiresAt ).toBe( expiresAt );
        } );

        it( 'should never give more than the time that was allowed after a restart', async () => {
            await allow( 5 );
            jest.setSystemTime( Date.now() - 3600000 );
            await startWorker();
            expect( ( await getBypass() ).expiresAt ).toBe( Date.now() + 300000 );
        } );
    } );

    it( 'should allow only the times that are offered', async () => {
        for ( const minutes of [ undefined, 0, 7, 600, '15' ] ) {
            expect( ( await allow( minutes ) ).success ).toBe( false );
        }
        expect( await getBypass() ).toBeNull();
    } );
} );
