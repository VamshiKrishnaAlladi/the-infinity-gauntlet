const { getBlockedPage, getReplacedTabs } = require( '../helpers/blocked-tabs' );

describe( 'Blocking from the popup', () => {
    let worker;
    let blockedUrls;

    beforeEach( () => {
        jest.useFakeTimers();
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        blockedUrls = [ 'video.example' ];
        chrome.storage.sync.get.mockImplementation( async () => ( { blockedUrls } ) );
        chrome.storage.sync.set.mockImplementation( async changes => { blockedUrls = changes.blockedUrls; } );
        chrome.tabs.query.mockResolvedValue( [] );
        jest.isolateModules( () => {
            worker = require( '../../src/service-worker' );
        } );
    } );

    afterEach( () => {
        worker.stopBadgeUpdate();
        worker.stopBypassExpirationChecker();
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    const getStatus = url => worker.handleMessage( { type: 'getBlockingStatus', url } );
    const blockReddit = () => worker.handleMessage( { type: 'blockFromTab', url: 'reddit.com' } );

    it( 'should report which entries block an address', async () => {
        await expect( getStatus( 'https://video.example/watch' ) ).resolves.toEqual( {
            success: true, isOn: true, matches: [ 'video.example' ], inForce: [ 'video.example' ], bypass: null, undo: null,
            earnedTime: null
        } );
        await expect( getStatus( 'https://reddit.com/' ) ).resolves.toEqual( expect.objectContaining( { matches: [] } ) );
    } );

    it( 'should block the tab and allow an undo', async () => {
        chrome.tabs.query.mockResolvedValue( [ { id: 7, url: 'https://www.reddit.com/r/all' } ] );
        await expect( blockReddit() ).resolves.toEqual( expect.objectContaining( { success: true } ) );
        expect( getReplacedTabs() ).toEqual( [ [ 7, getBlockedPage( 'https://www.reddit.com/r/all' ) ] ] );
        expect( ( await getStatus( 'https://www.reddit.com/r/all' ) ).undo.entry ).toBe( 'reddit.com' );

        await expect( worker.handleMessage( { type: 'undoBlock', url: 'reddit.com' } ) )
            .resolves.toEqual( { success: true, urls: [ 'video.example' ] } );
        expect( ( await getStatus( 'https://www.reddit.com/r/all' ) ).matches ).toEqual( [] );
    } );

    it( 'should have the undo ready before the tab is sent to the blocked page', async () => {
        chrome.tabs.query.mockResolvedValue( [ { id: 7, url: 'https://www.reddit.com/r/all' } ] );
        let statusDuringRedirect;
        chrome.scripting.executeScript.mockImplementationOnce( async () => {
            statusDuringRedirect = await getStatus( 'https://www.reddit.com/r/all' );
        } );

        await blockReddit();

        expect( statusDuringRedirect.undo.entry ).toBe( 'reddit.com' );
    } );

    it( 'should refuse an undo after ten seconds, or for any other entry', async () => {
        await blockReddit();
        await expect( worker.handleMessage( { type: 'undoBlock', url: 'video.example' } ) )
            .resolves.toEqual( expect.objectContaining( { success: false } ) );

        jest.advanceTimersByTime( 10000 );

        expect( ( await getStatus( 'https://reddit.com/' ) ).undo ).toBeNull();
        await expect( worker.handleMessage( { type: 'undoBlock', url: 'reddit.com' } ) )
            .resolves.toEqual( expect.objectContaining( { success: false } ) );
        expect( blockedUrls ).toEqual( [ 'video.example', 'reddit.com' ] );
    } );

    it( 'should not offer an undo when blocking fails', async () => {
        chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage full' ) );
        await expect( blockReddit() ).rejects.toThrow( 'Storage full' );
        expect( ( await getStatus( 'https://reddit.com/' ) ).undo ).toBeNull();
    } );

    it( 'should report time left, then end access and block open tabs again', async () => {
        const url = 'https://video.example/watch';
        await worker.handleMessage( { type: 'addBypass', url, minutes: 5 } );
        expect( ( await getStatus( url ) ).bypass ).toEqual( {
            entry: 'video.example', expiresAt: Date.now() + 300000, durationMs: 300000
        } );

        chrome.tabs.query.mockResolvedValue( [ { id: 9, url } ] );
        await expect( worker.handleMessage( { type: 'endBypass', url } ) ).resolves.toEqual( { success: true } );

        expect( ( await getStatus( url ) ).bypass ).toBeNull();
        expect( getReplacedTabs() ).toEqual( [ [ 9, getBlockedPage( url ) ] ] );
        expect( chrome.action.setBadgeText ).toHaveBeenLastCalledWith( { text: '' } );
    } );

    it( 'should leave access to other sites alone when one ends', async () => {
        blockedUrls = [ 'video.example', 'other.example' ];
        await worker.addBypass( 'https://video.example/', 5 );
        await worker.addBypass( 'https://other.example/', 5 );

        await worker.handleMessage( { type: 'endBypass', url: 'https://video.example/' } );

        expect( ( await getStatus( 'https://other.example/' ) ).bypass ).not.toBeNull();
    } );

    it( 'should allow only what the block covers', async () => {
        blockedUrls = [ 'video.example/shorts', 'page:https://video.example/live' ];
        await worker.addBypass( 'https://video.example/shorts/1', 5 );

        expect( ( await getStatus( 'https://video.example/shorts/2' ) ).inForce ).toEqual( [] );
        expect( ( await getStatus( 'https://video.example/live' ) ).inForce ).toEqual( [ 'page:https://video.example/live' ] );
    } );

    it( 'should keep a page blocked when a second block covers it, until that one is allowed too', async () => {
        const url = 'https://video.example/shorts/1';
        await worker.addBypass( url, 15 );
        blockedUrls = [ 'video.example', 'video.example/shorts' ];

        expect( await getStatus( url ) ).toEqual( expect.objectContaining( {
            inForce: [ 'video.example/shorts' ], bypass: null
        } ) );

        await worker.addBypass( url, 5 );
        const { inForce, bypass } = await getStatus( url );
        expect( inForce ).toEqual( [] );
        expect( bypass ).toEqual( { entry: 'video.example/shorts', expiresAt: Date.now() + 300000, durationMs: 300000 } );
    } );

    it( 'should not keep access for a site that is removed and blocked again', async () => {
        await worker.addBypass( 'https://video.example/', 60 );
        await worker.handleMessage( { type: 'removeUrl', url: 'video.example' } );
        await worker.handleMessage( { type: 'addUrl', url: 'video.example' } );

        expect( ( await getStatus( 'https://video.example/' ) ).inForce ).toEqual( [ 'video.example' ] );
    } );

    it( 'should say that the time is up when the page asks to end time that has just run out', async () => {
        const url = 'https://video.example/watch';
        await worker.addBypass( url, 5 );
        jest.setSystemTime( Date.now() + 300000 );
        chrome.tabs.query.mockResolvedValue( [ { id: 9, url } ] );

        await worker.handleMessage( { type: 'endBypass', key: 'entry:video.example' } );
        expect( getReplacedTabs() ).toEqual( [ [ 9, getBlockedPage( url, '&ended=300' ) ] ] );
    } );
} );
