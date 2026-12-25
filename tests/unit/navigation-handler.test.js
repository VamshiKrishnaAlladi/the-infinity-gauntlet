const { getBlockedPage, getReplacedTabs } = require( '../helpers/blocked-tabs' );

const VIDEO = 'https://video.example/shorts/1';
const OPEN_VIDEO = 'https://video.example/watch';
const listeners = {};

describe( 'Navigation handling', () => {
    let worker;

    const navigate = ( eventName, url, frameId = 0 ) => listeners[ eventName ]( { frameId, tabId: 7, url } );
    const start = url => navigate( 'onBeforeNavigate', url );
    const showInTab = ( url, openerTabId ) => chrome.tabs.get.mockResolvedValue( { id: 7, url, openerTabId } );
    const goBack = () => worker.handleMessage( { type: 'goBack', tabId: 7 } );

    beforeEach( () => {
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'x.com', 'video.example/shorts' ] } );
        chrome.scripting.executeScript.mockResolvedValue( [] );
        chrome.tabs.goBack.mockResolvedValue();
        showInTab( 'https://news.example/' );
        jest.isolateModules( () => {
            for ( const name of [ 'onBeforeNavigate', 'onCommitted', 'onHistoryStateUpdated', 'onReferenceFragmentUpdated' ] ) {
                chrome.webNavigation[ name ].addListener.mockImplementation( listener => { listeners[ name ] = listener; } );
            }
            worker = require( '../../src/service-worker' );
        } );
    } );

    afterEach( () => {
        worker.stopBadgeUpdate();
        worker.stopBypassExpirationChecker();
        jest.useRealTimers();
        jest.restoreAllMocks();
    } );

    it( 'should stop a blocked address before it loads', async () => {
        await start( 'https://x.com/home' );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: getBlockedPage( 'https://x.com/home' ) } );
    } );

    it.each( [
        [ 'onCommitted', 'https://x.com/after-redirect' ],
        [ 'onHistoryStateUpdated', VIDEO ],
        [ 'onReferenceFragmentUpdated', 'https://x.com/#/home' ]
    ] )( 'should replace a blocked address reported by %s, so Back skips it', async ( eventName, url ) => {
        await navigate( eventName, url );
        expect( getReplacedTabs() ).toEqual( [ [ 7, getBlockedPage( url ) ] ] );
        expect( chrome.tabs.update ).not.toHaveBeenCalled();
    } );

    it( 'should replace a page that is reloaded after its site was blocked', async () => {
        showInTab( 'https://x.com/home' );
        await start( 'https://x.com/home' );
        expect( getReplacedTabs() ).toEqual( [ [ 7, getBlockedPage( 'https://x.com/home' ) ] ] );
    } );

    it( 'should let Back leave the blocked page and replace the address once it arrives', async () => {
        showInTab( getBlockedPage( VIDEO ) );
        await start( VIDEO );
        expect( chrome.tabs.update ).not.toHaveBeenCalled();

        await navigate( 'onCommitted', VIDEO );
        expect( getReplacedTabs() ).toEqual( [ [ 7, getBlockedPage( VIDEO ) ] ] );
    } );

    it( 'should send the tab to the blocked page when its page cannot be replaced', async () => {
        chrome.scripting.executeScript.mockRejectedValue( new Error( 'Cannot access contents of the page' ) );
        showInTab( VIDEO );
        await navigate( 'onCommitted', VIDEO );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: getBlockedPage( VIDEO ) } );
    } );

    it( 'should not wait forever for a page that is asleep, or follow a tab that has moved on', async () => {
        jest.useFakeTimers();
        chrome.scripting.executeScript.mockReturnValue( new Promise( () => { } ) );
        showInTab( VIDEO );
        const blocked = navigate( 'onCommitted', VIDEO );
        await jest.advanceTimersByTimeAsync( 1000 );
        await blocked;
        expect( chrome.tabs.update ).toHaveBeenCalledTimes( 1 );

        showInTab( OPEN_VIDEO );
        const moved = navigate( 'onCommitted', VIDEO );
        await jest.advanceTimersByTimeAsync( 1000 );
        await moved;
        expect( chrome.tabs.update ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'should leave a tab alone when it has moved on before its page is replaced', async () => {
        chrome.scripting.executeScript.mockImplementation( async ( { func, args } ) => [ { result: func( ...args ) } ] );
        showInTab( OPEN_VIDEO );
        await navigate( 'onCommitted', VIDEO );
        expect( chrome.tabs.update ).not.toHaveBeenCalled();
        expect( console.error ).not.toHaveBeenCalled();

        showInTab( VIDEO );
        await navigate( 'onCommitted', VIDEO );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: getBlockedPage( VIDEO ) } );
    } );

    it( 'should block the other open tabs when one of them fails', async () => {
        chrome.tabs.query.mockResolvedValue( [ { id: 1, url: VIDEO }, { id: 2, url: VIDEO } ] );
        chrome.scripting.executeScript.mockRejectedValueOnce( new Error( 'Tab closed' ) );
        chrome.tabs.get.mockRejectedValue( new Error( 'No tab with id: 1' ) );
        await worker.blockMatchingTabs( [ 'video.example' ] );
        expect( getReplacedTabs() ).toContainEqual( [ 2, getBlockedPage( VIDEO ) ] );
    } );

    it( 'should ignore open addresses, subframes and browser pages', async () => {
        await navigate( 'onHistoryStateUpdated', OPEN_VIDEO );
        await navigate( 'onHistoryStateUpdated', 'https://x.com/embed', 3 );
        await navigate( 'onBeforeNavigate', 'https://x.com/embed', 3 );
        await start( 'chrome://settings/' );
        expect( getReplacedTabs() ).toEqual( [] );
        expect( chrome.tabs.update ).not.toHaveBeenCalled();
    } );

    it( 'should let in-page navigation through while the block is allowed', async () => {
        await worker.addBypass( VIDEO, 5 );
        await navigate( 'onHistoryStateUpdated', 'https://video.example/shorts/2' );
        expect( getReplacedTabs() ).toEqual( [] );
    } );

    describe( 'Go back', () => {
        it( 'should pass every blocked address without loading it, and stop at the first open one', async () => {
            await goBack();
            await start( VIDEO );
            await start( getBlockedPage( 'https://x.com/home' ) );
            expect( chrome.tabs.goBack ).toHaveBeenCalledTimes( 3 );

            await start( OPEN_VIDEO );
            await navigate( 'onCommitted', OPEN_VIDEO );
            expect( chrome.tabs.goBack ).toHaveBeenCalledTimes( 3 );
            expect( getReplacedTabs() ).toEqual( [] );
        } );

        it( 'should leave an address alone that arrives although it was passed', async () => {
            await goBack();
            await start( VIDEO );
            await navigate( 'onCommitted', VIDEO );
            expect( getReplacedTabs() ).toEqual( [] );
        } );

        it( 'should handle later visits as usual', async () => {
            await goBack();
            await navigate( 'onCommitted', OPEN_VIDEO );
            await start( VIDEO );
            expect( chrome.tabs.goBack ).toHaveBeenCalledTimes( 1 );
            expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: getBlockedPage( VIDEO ) } );
        } );

        it( 'should close a tab that a link opened when there is nothing to go back to', async () => {
            chrome.tabs.goBack.mockRejectedValue( new Error( 'Cannot find a next page in history.' ) );
            showInTab( getBlockedPage( VIDEO ), 3 );
            await goBack();
            expect( chrome.tabs.remove ).toHaveBeenCalledWith( 7 );
        } );

        it( 'should show a new tab page in any other tab', async () => {
            chrome.tabs.goBack.mockRejectedValue( new Error( 'Cannot find a next page in history.' ) );
            showInTab( getBlockedPage( VIDEO ) );
            await goBack();
            expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: 'chrome://newtab/' } );
        } );
    } );
} );
