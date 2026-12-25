const BLOCKED_PAGE = 'chrome-extension://test/src/blocked.html';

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
    const blockReddit = () => worker.handleMessage( {
        type: 'blockFromTab',
        url: 'reddit.com',
        tabUrl: 'https://www.reddit.com/r/all'
    } );

    it( 'should report which entries block an address', async () => {
        await expect( getStatus( 'https://video.example/watch' ) ).resolves.toEqual( {
            success: true, matches: [ 'video.example' ], bypass: null, undo: null
        } );
        await expect( getStatus( 'https://reddit.com/' ) ).resolves.toEqual( expect.objectContaining( { matches: [] } ) );
    } );

    it( 'should block the tab and allow an undo that restores it', async () => {
        chrome.tabs.query.mockResolvedValue( [ { id: 7, url: 'https://www.reddit.com/r/all' } ] );
        await expect( blockReddit() ).resolves.toEqual( expect.objectContaining( { success: true } ) );
        const blockedTabUrl = `${BLOCKED_PAGE}?url=${encodeURIComponent( 'https://www.reddit.com/r/all' )}`;
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: blockedTabUrl } );
        expect( ( await getStatus( 'https://www.reddit.com/r/all' ) ).undo.entry ).toBe( 'reddit.com' );

        chrome.tabs.query.mockResolvedValue( [ { id: 7, url: blockedTabUrl } ] );
        await expect( worker.handleMessage( { type: 'undoBlock', url: 'reddit.com' } ) )
            .resolves.toEqual( { success: true, urls: [ 'video.example' ] } );
        expect( chrome.tabs.update ).toHaveBeenLastCalledWith( 7, { url: 'https://www.reddit.com/r/all' } );
    } );

    it( 'should have the undo ready before the tab is sent to the blocked page', async () => {
        chrome.tabs.query.mockResolvedValue( [ { id: 7, url: 'https://www.reddit.com/r/all' } ] );
        let statusDuringRedirect;
        chrome.tabs.update.mockImplementationOnce( async () => {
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
        await worker.handleMessage( { type: 'addBypass', url, duration: 60000 } );
        expect( ( await getStatus( url ) ).bypass ).toEqual( { expiresAt: Date.now() + 60000, durationMs: 60000 } );

        chrome.tabs.query.mockResolvedValue( [ { id: 9, url } ] );
        await expect( worker.handleMessage( { type: 'endBypass', url } ) ).resolves.toEqual( { success: true } );

        expect( ( await getStatus( url ) ).bypass ).toBeNull();
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: `${BLOCKED_PAGE}?url=${encodeURIComponent( url )}` } );
        expect( chrome.action.setBadgeText ).toHaveBeenLastCalledWith( { text: '' } );
    } );

    it( 'should leave access to other sites alone when one ends', async () => {
        worker.addBypass( 'https://video.example/', 60000 );
        worker.addBypass( 'https://other.example/', 60000 );

        await worker.handleMessage( { type: 'endBypass', url: 'https://video.example/' } );

        expect( worker.hasActiveBypass( 'https://other.example/' ) ).toBe( true );
    } );

    it( 'should end leftover access when the site is blocked again', async () => {
        worker.addBypass( 'https://www.reddit.com/', 60000 );
        chrome.tabs.query.mockResolvedValue( [ { id: 7, url: 'https://www.reddit.com/r/all' } ] );

        await blockReddit();

        expect( chrome.tabs.update ).toHaveBeenCalledTimes( 1 );
    } );
} );
