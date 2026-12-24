const listeners = {};

function loadServiceWorker() {
    jest.isolateModules( () => {
        for ( const name of [ 'onBeforeNavigate', 'onCommitted', 'onHistoryStateUpdated', 'onReferenceFragmentUpdated' ] ) {
            chrome.webNavigation[ name ].addListener.mockImplementation( listener => {
                listeners[ name ] = listener;
            } );
        }
        listeners.worker = require( '../../src/service-worker' );
    } );
}

function blockedPageUrl( url ) {
    return `chrome-extension://test/src/blocked.html?url=${encodeURIComponent( url )}`;
}

describe( 'Navigation handling', () => {
    beforeEach( () => {
        chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'x.com', 'video.example/shorts' ] } );
        loadServiceWorker();
    } );

    afterEach( () => {
        listeners.worker.stopBadgeUpdate();
        listeners.worker.stopBypassExpirationChecker();
    } );

    it.each( [
        [ 'onBeforeNavigate', 'https://x.com/home' ],
        [ 'onCommitted', 'https://x.com/after-redirect' ],
        [ 'onHistoryStateUpdated', 'https://video.example/shorts/1' ],
        [ 'onReferenceFragmentUpdated', 'https://x.com/#/home' ]
    ] )( 'should redirect a blocked address reported by %s', async ( eventName, url ) => {
        await listeners[ eventName ]( { frameId: 0, tabId: 7, url } );

        expect( chrome.tabs.update ).toHaveBeenCalledWith( 7, { url: blockedPageUrl( url ) } );
    } );

    it( 'should ignore in-page navigation to allowed addresses and in subframes', async () => {
        await listeners.onHistoryStateUpdated( { frameId: 0, tabId: 7, url: 'https://video.example/watch' } );
        await listeners.onHistoryStateUpdated( { frameId: 3, tabId: 7, url: 'https://x.com/embed' } );

        expect( chrome.tabs.update ).not.toHaveBeenCalled();
    } );

    it( 'should let in-page navigation through while a bypass is active', async () => {
        listeners.worker.addBypass( 'https://video.example/shorts/1', 60000 );

        await listeners.onHistoryStateUpdated( { frameId: 0, tabId: 7, url: 'https://video.example/shorts/2' } );

        expect( chrome.tabs.update ).not.toHaveBeenCalled();
    } );

    it( 'should not extend a bypass to addresses that only mention the bypassed site', () => {
        listeners.worker.addBypass( 'https://x.com/home', 60000 );

        expect( listeners.worker.hasActiveBypass( 'https://x.com/other' ) ).toBe( true );
        expect( listeners.worker.hasActiveBypass( 'https://foox.com/' ) ).toBe( false );
        expect( listeners.worker.hasActiveBypass( 'https://search.example/?q=x.com' ) ).toBe( false );
    } );
} );
