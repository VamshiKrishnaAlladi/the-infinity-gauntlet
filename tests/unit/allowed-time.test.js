const VIDEO = 'https://video.example/watch';
const BLOCKED_VIDEO = `chrome-extension://test/src/blocked.html?url=${encodeURIComponent( VIDEO )}`;

describe( 'Allowed time across restarts', () => {
    let worker;
    let local;

    const copy = value => JSON.parse( JSON.stringify( value ) );
    const settle = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };
    const getBypass = async () => ( await worker.handleMessage( { type: 'getBlockingStatus', url: VIDEO } ) ).bypass;
    const allow = duration => worker.handleMessage( { type: 'addBypass', url: VIDEO, duration } );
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
        chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'video.example' ] } );
        chrome.tabs.query.mockResolvedValue( [ { id: 9, url: VIDEO } ] );
        await startWorker();
        chrome.tabs.update.mockClear();
    } );

    afterEach( () => {
        stopWorker();
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    it( 'should keep the same end time after a restart, with the badge running again', async () => {
        await allow( 600000 );
        const before = await getBypass();
        jest.setSystemTime( Date.now() + 120000 );
        chrome.action.setBadgeText.mockClear();

        await startWorker();

        expect( await getBypass() ).toEqual( before );
        expect( chrome.tabs.update ).not.toHaveBeenCalled();
        expect( chrome.action.setBadgeText ).toHaveBeenLastCalledWith( { text: '8:00' } );
        expect( chrome.alarms.create ).toHaveBeenLastCalledWith( 'end-allowed-time', { when: before.expiresAt } );
    } );

    it( 'should block open tabs on start when the time ran out while the browser was closed', async () => {
        await allow( 600000 );
        jest.setSystemTime( Date.now() + 600001 );

        await startWorker();

        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: BLOCKED_VIDEO } );
        expect( await getBypass() ).toBeNull();
        expect( local.allowedUntil ).toEqual( {} );
    } );

    it( 'should block a page that loads before the saved time has been read', async () => {
        await allow( 600000 );
        let finishReading;
        chrome.storage.local.get.mockReturnValue( new Promise( resolve => { finishReading = resolve; } ) );
        await startWorker();

        const navigation = worker.handleNavigation( { frameId: 0, tabId: 9, url: VIDEO } );
        await settle();
        expect( chrome.tabs.update ).not.toHaveBeenCalled();

        finishReading( {} );
        await navigation;
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: BLOCKED_VIDEO } );
    } );

    it( 'should end access when the alarm rings', async () => {
        await allow( 60000 );
        jest.setSystemTime( Date.now() + 60000 );

        await ringAlarm( 'something-else' );
        expect( chrome.tabs.update ).not.toHaveBeenCalled();

        await ringAlarm( 'end-allowed-time' );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: BLOCKED_VIDEO } );
        expect( chrome.alarms.clear ).toHaveBeenLastCalledWith( 'end-allowed-time' );
    } );

    it( 'should still block open tabs when another page was visited just after the time ran out', async () => {
        await allow( 60000 );
        jest.setSystemTime( Date.now() + 60000 );
        await worker.handleNavigation( { frameId: 0, tabId: 3, url: 'https://other.example/' } );

        await ringAlarm( 'end-allowed-time' );

        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: BLOCKED_VIDEO } );
    } );

    it( 'should set the alarm for whichever site ends first', async () => {
        await allow( 600000 );
        await worker.handleMessage( { type: 'addBypass', url: 'https://other.example/', duration: 60000 } );
        expect( chrome.alarms.create ).toHaveBeenLastCalledWith( 'end-allowed-time', { when: Date.now() + 60000 } );
    } );

    it( 'should not bring back access that was ended early', async () => {
        await allow( 600000 );
        await worker.handleMessage( { type: 'endBypass', url: VIDEO } );
        await startWorker();
        expect( await getBypass() ).toBeNull();
    } );

    it( 'should keep blocking when the saved time is damaged or cannot be read', async () => {
        local.allowedUntil = { 'video.example': { expiresAt: 'soon' } };
        await startWorker();
        expect( await getBypass() ).toBeNull();

        chrome.storage.local.get.mockRejectedValue( new Error( 'Storage unavailable' ) );
        await startWorker();
        expect( await getBypass() ).toBeNull();
    } );
} );
