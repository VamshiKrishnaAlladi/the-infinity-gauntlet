const {
    getBlockedUrls,
    saveBlockedUrls,
    handleMessage,
    initialize,
    endLostCapture,
    watchCaptureFromPage,
    buildScrollPositions,
    isExpectedPermissionError,
    prepareStickyElementsForScreenshot,
    setStickyElementsForScreenshot,
    restoreStickyElementsForScreenshot,
    renderCaptureNotice,
    removeCaptureNotice
} = require( '../../src/service-worker' );
const screenshotStore = require( '../../src/screenshot-store' );
const { getTemporaryScreenshot } = screenshotStore;

describe( 'Service Worker Module', () => {
    beforeEach( () => {
        jest.clearAllMocks();
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
    } );

    afterEach( () => {
        jest.restoreAllMocks();
    } );

    describe( 'Message Handler Responses', () => {
        describe( 'getBlockedUrls message', () => {
            it( 'should return success with URLs when storage has data', async () => {
                chrome.storage.sync.get.mockResolvedValue( {
                    blockedUrls: [ 'youtube.com', 'twitter.com' ]
                } );

                const response = await handleMessage( { type: 'getBlockedUrls' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).toEqual( [ 'youtube.com', 'twitter.com' ] );
            } );

            it( 'should return success with empty array when storage is empty', async () => {
                chrome.storage.sync.get.mockResolvedValue( {} );

                const response = await handleMessage( { type: 'getBlockedUrls' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).toEqual( [] );
            } );

            it( 'should call chrome.storage.sync.get with correct key', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [] } );

                await handleMessage( { type: 'getBlockedUrls' } );

                expect( chrome.storage.sync.get ).toHaveBeenCalledWith( [ 'blockedUrls' ] );
            } );
        } );

        describe( 'addUrl message', () => {
            it( 'should return success and updated list when adding valid URL', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'youtube.com' ] } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                const response = await handleMessage( { type: 'addUrl', url: 'twitter.com' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).toContain( 'youtube.com' );
                expect( response.urls ).toContain( 'twitter.com' );
            } );

            it( 'should return error for empty URL', async () => {
                const response = await handleMessage( { type: 'addUrl', url: '' } );

                expect( response.success ).toBe( false );
                expect( response.error ).toBe( 'Please enter a valid URL' );
            } );

            it( 'should return error for whitespace-only URL', async () => {
                const response = await handleMessage( { type: 'addUrl', url: '   ' } );

                expect( response.success ).toBe( false );
                expect( response.error ).toBe( 'Please enter a valid URL' );
            } );

            it( 'should return error for duplicate URL', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'youtube.com' ] } );

                const response = await handleMessage( { type: 'addUrl', url: 'youtube.com' } );

                expect( response.success ).toBe( false );
                expect( response.error ).toBe( 'This URL is already blocked' );
            } );

            it( 'should return error for case-insensitive duplicate URL', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'YouTube.com' ] } );

                const response = await handleMessage( { type: 'addUrl', url: 'youtube.com' } );

                expect( response.success ).toBe( false );
                expect( response.error ).toBe( 'This URL is already blocked' );
            } );

            it( 'should trim URL before adding', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [] } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                const response = await handleMessage( { type: 'addUrl', url: '  twitter.com  ' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).toContain( 'twitter.com' );
            } );

            it( 'should save updated list to storage', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'youtube.com' ] } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                await handleMessage( { type: 'addUrl', url: 'twitter.com' } );

                expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                    blockedUrls: [ 'youtube.com', 'twitter.com' ]
                } );
            } );
        } );

        describe( 'removeUrl message', () => {
            it( 'should return success and updated list when removing URL', async () => {
                chrome.storage.sync.get.mockResolvedValue( {
                    blockedUrls: [ 'youtube.com', 'twitter.com' ]
                } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                const response = await handleMessage( { type: 'removeUrl', url: 'youtube.com' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).not.toContain( 'youtube.com' );
                expect( response.urls ).toContain( 'twitter.com' );
            } );

            it( 'should remove URL case-insensitively', async () => {
                chrome.storage.sync.get.mockResolvedValue( {
                    blockedUrls: [ 'YouTube.com', 'twitter.com' ]
                } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                const response = await handleMessage( { type: 'removeUrl', url: 'youtube.com' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).toEqual( [ 'twitter.com' ] );
            } );

            it( 'should handle removing URL with leading/trailing spaces', async () => {
                chrome.storage.sync.get.mockResolvedValue( {
                    blockedUrls: [ 'youtube.com', 'twitter.com' ]
                } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                const response = await handleMessage( { type: 'removeUrl', url: '  youtube.com  ' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).not.toContain( 'youtube.com' );
            } );

            it( 'should save updated list to storage after removal', async () => {
                chrome.storage.sync.get.mockResolvedValue( {
                    blockedUrls: [ 'youtube.com', 'twitter.com' ]
                } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                await handleMessage( { type: 'removeUrl', url: 'youtube.com' } );

                expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                    blockedUrls: [ 'twitter.com' ]
                } );
            } );

            it( 'should return empty list when removing last URL', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'youtube.com' ] } );
                chrome.storage.sync.set.mockResolvedValue( undefined );

                const response = await handleMessage( { type: 'removeUrl', url: 'youtube.com' } );

                expect( response.success ).toBe( true );
                expect( response.urls ).toEqual( [] );
            } );

            it( 'should return error for invalid URL (non-string or empty)', async () => {
                expect( await handleMessage( { type: 'removeUrl', url: '' } ) )
                    .toEqual( { success: false, error: 'Please enter a valid URL' } );
                expect( await handleMessage( { type: 'removeUrl', url: null } ) )
                    .toEqual( { success: false, error: 'Please enter a valid URL' } );
                expect( await handleMessage( { type: 'removeUrl' } ) )
                    .toEqual( { success: false, error: 'Please enter a valid URL' } );
            } );
        } );

        describe( 'unknown message type', () => {
            it( 'should return error for unknown message type', async () => {
                const response = await handleMessage( { type: 'unknownType' } );

                expect( response.success ).toBe( false );
                expect( response.error ).toBe( 'Unknown message type: unknownType' );
            } );

            it( 'should return error for undefined message type', async () => {
                const response = await handleMessage( {} );

                expect( response.success ).toBe( false );
                expect( response.error ).toBe( 'Unknown message type: undefined' );
            } );
        } );

        describe( 'message listener errors', () => {
            it( 'should classify activeTab denials as expected permission errors', () => {
                expect( isExpectedPermissionError(
                    new Error( 'The activeTab permission is not in effect because this extension has not been invoked.' )
                ) ).toBe( true );

                expect( isExpectedPermissionError(
                    new Error( 'Unexpected screenshot failure' )
                ) ).toBe( false );
            } );
        } );

        describe( 'captureScreenshot message', () => {
            function mockScreenshotExecution( metricsOverride = {}, captureScrollPositions = [] ) {
                const metrics = {
                    scrollWidth: 800,
                    scrollHeight: 1000,
                    captureScrollHeight: 1000,
                    captureViewportHeight: 500,
                    scrollContainerTop: 0,
                    scrollContainerBottom: 500,
                    scrollContainerLeft: 0,
                    scrollContainerRight: 800,
                    viewportWidth: 800,
                    viewportHeight: 500,
                    scrollX: 0,
                    scrollY: 0,
                    devicePixelRatio: 1,
                    backgroundColor: 'rgb(17, 24, 39)',
                    usesElementScroll: false,
                    title: 'Test Page',
                    ...metricsOverride
                };
                let captureScrollPositionIndex = 0;

                chrome.tabs.query.mockResolvedValue( [
                    { id: 123, windowId: 456, index: 4, url: 'https://example.com/page' }
                ] );
                chrome.scripting.executeScript.mockImplementation( async ( { func, args = [] } ) => {
                    if ( func.name === 'getScreenshotPageMetrics' ) {
                        return [ { result: metrics } ];
                    }
                    if ( func.name === 'scrollPageForScreenshot' ) {
                        return [ {
                            result: {
                                scrollX: args[ 0 ] || 0,
                                scrollY: args[ 1 ] || 0
                            }
                        } ];
                    }
                    if ( func.name === 'getScreenshotScrollPosition' ) {
                        if ( captureScrollPositions.length === 0 ) return [ { result: {} } ];

                        const scrollY = captureScrollPositions[ captureScrollPositionIndex++ ];
                        return [ {
                            result: {
                                scrollX: 0,
                                scrollY: scrollY ?? 0
                            }
                        } ];
                    }
                    return [ { result: {} } ];
                } );
                chrome.tabs.get.mockResolvedValue( { id: 123, windowId: 456, active: true } );
                chrome.tabs.captureVisibleTab.mockResolvedValue( 'data:image/png;base64,tile' );
                chrome.runtime.getContexts.mockResolvedValue( [] );
                chrome.offscreen.createDocument.mockResolvedValue( undefined );
                chrome.runtime.sendMessage.mockResolvedValue( {
                    success: true,
                    dataUrl: 'data:image/png;base64,stitched'
                } );
                chrome.tabs.create.mockResolvedValue( { id: 789 } );
            }

            it( 'should capture, stitch, store, and open screenshot review tab', async () => {
                mockScreenshotExecution();

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( response ).toEqual( expect.objectContaining( {
                    success: true,
                    screenshotId: expect.any( String ),
                    reviewTabId: 789,
                    tileCount: 3
                } ) );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 3 );
                expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                    type: 'stitchScreenshotTiles',
                    payload: expect.objectContaining( {
                        tiles: expect.any( Array ),
                        metrics: expect.objectContaining( {
                            scrollHeight: 1000,
                            backgroundColor: 'rgb(17, 24, 39)'
                        } )
                    } )
                } );
                expect( chrome.downloads.download ).not.toHaveBeenCalled();
                expect( chrome.tabs.create ).toHaveBeenCalledWith( expect.objectContaining( {
                    url: expect.stringContaining( `src/screenshot-review.html?id=${encodeURIComponent( response.screenshotId )}` ),
                    active: true,
                    windowId: 456,
                    index: 5
                } ) );

                await expect( getTemporaryScreenshot( response.screenshotId ) )
                    .resolves.toEqual( expect.objectContaining( {
                        dataUrl: 'data:image/png;base64,stitched',
                        title: 'Test Page'
                    } ) );
            } );

            it( 'should remember which site was captured, but not the page address', async () => {
                mockScreenshotExecution();

                const { screenshotId } = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                const item = await screenshotStore.getScreenshotLibraryItem( screenshotId );
                expect( item.hostname ).toBe( 'example.com' );
                expect( JSON.stringify( item ) ).not.toContain( 'example.com/page' );
            } );

            it.each( [
                [ 'with the capture time', {}, '[2026-05-25 11.26.07 AM] Test Page.png' ],
                [ 'without it when switched off', { screenshotIncludeTimestamp: false }, 'Test Page.png' ]
            ] )( 'should name a screenshot that could not be saved %s', async ( name, settings, filename ) => {
                mockScreenshotExecution();
                jest.spyOn( Date, 'now' ).mockReturnValue( new Date( 2026, 4, 25, 11, 26, 7 ).getTime() );
                jest.spyOn( screenshotStore, 'createScreenshotLibraryItem' ).mockRejectedValueOnce( new Error( 'Disk full' ) );
                chrome.storage.local.get.mockResolvedValue( settings );

                const { fallbackDownloadId } = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );
                await handleMessage( { type: 'downloadCapturedScreenshotFallback', fallbackDownloadId } );

                expect( chrome.downloads.download ).toHaveBeenCalledWith( expect.objectContaining( { filename } ) );
            } );

            it( 'should store scroll positions observed at capture time', async () => {
                mockScreenshotExecution( {}, [ 0, 245, 500 ] );

                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                    type: 'stitchScreenshotTiles',
                    payload: expect.objectContaining( {
                        tiles: [
                            expect.objectContaining( { y: 0 } ),
                            expect.objectContaining( { y: 245 } ),
                            expect.objectContaining( { y: 500 } )
                        ]
                    } )
                } );
            } );

            it( 'should not inject screenshot helpers into iframe frames', async () => {
                mockScreenshotExecution();

                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( chrome.scripting.executeScript ).not.toHaveBeenCalledWith(
                    expect.objectContaining( {
                        target: expect.objectContaining( {
                            allFrames: true
                        } )
                    } )
                );
            } );

            it( 'should capture from the scrollable iframe when it owns the page scroll', async () => {
                const mainMetrics = {
                    scrollWidth: 800,
                    scrollHeight: 500,
                    captureScrollHeight: 500,
                    captureViewportHeight: 500,
                    scrollContainerTop: 0,
                    scrollContainerBottom: 500,
                    scrollContainerLeft: 0,
                    scrollContainerRight: 800,
                    viewportWidth: 800,
                    viewportHeight: 500,
                    scrollX: 0,
                    scrollY: 0,
                    devicePixelRatio: 1,
                    backgroundColor: 'rgb(17, 24, 39)',
                    usesElementScroll: false,
                    title: 'Host Page'
                };
                const iframeMetrics = {
                    ...mainMetrics,
                    scrollHeight: 1100,
                    captureScrollHeight: 1000,
                    captureViewportHeight: 500,
                    scrollContainerTop: 100,
                    scrollContainerBottom: 600,
                    usesElementScroll: true,
                    title: 'Users'
                };
                const scrollFrameIds = [];

                chrome.tabs.query.mockResolvedValue( [
                    { id: 123, windowId: 456, index: 4, url: 'https://example.com/page' }
                ] );
                chrome.webNavigation.getAllFrames.mockResolvedValue( [
                    { frameId: 0 },
                    { frameId: 5 },
                    { frameId: 9 }
                ] );
                chrome.scripting.executeScript.mockImplementation( async ( { target, func, args = [] } ) => {
                    const frameId = target.frameIds?.[ 0 ] ?? 0;
                    if ( frameId === 9 ) throw new Error( 'Cannot access frame' );

                    if ( func.name === 'getScreenshotPageMetrics' ) {
                        return [ { result: frameId === 5 ? iframeMetrics : mainMetrics } ];
                    }
                    if ( func.name === 'scrollPageForScreenshot' ) {
                        scrollFrameIds.push( frameId );
                        return [ {
                            result: {
                                scrollX: args[ 0 ] || 0,
                                scrollY: args[ 1 ] || 0
                            }
                        } ];
                    }
                    if ( func.name === 'getScreenshotScrollPosition' ) {
                        return [ { result: { scrollX: 0, scrollY: 0 } } ];
                    }
                    return [ { result: {} } ];
                } );
                chrome.tabs.get.mockResolvedValue( { id: 123, windowId: 456, active: true } );
                chrome.tabs.captureVisibleTab.mockResolvedValue( 'data:image/png;base64,tile' );
                chrome.runtime.getContexts.mockResolvedValue( [] );
                chrome.offscreen.createDocument.mockResolvedValue( undefined );
                chrome.runtime.sendMessage.mockResolvedValue( {
                    success: true,
                    dataUrl: 'data:image/png;base64,stitched'
                } );
                chrome.tabs.create.mockResolvedValue( { id: 789 } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( response ).toEqual( expect.objectContaining( {
                    success: true,
                    tileCount: 3
                } ) );
                expect( scrollFrameIds ).toEqual( expect.arrayContaining( [ 5 ] ) );
                expect( scrollFrameIds.every( frameId => frameId === 5 ) ).toBe( true );
                expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                    type: 'stitchScreenshotTiles',
                    payload: expect.objectContaining( {
                        metrics: expect.objectContaining( {
                            captureFrameId: 5,
                            title: 'Users'
                        } )
                    } )
                } );
            } );

            function getExecutedFunctionNames() {
                return chrome.scripting.executeScript.mock.calls.map( ( [ { func } ] ) => func.name );
            }

            function expectStoppedCapture( response, reason ) {
                expect( response ).toEqual( {
                    success: false,
                    error: expect.stringContaining( reason )
                } );
                expect( chrome.runtime.sendMessage ).not.toHaveBeenCalled();
                expect( chrome.tabs.create ).not.toHaveBeenCalled();
                expect( chrome.tabs.onActivated.removeListener )
                    .toHaveBeenCalledWith( chrome.tabs.onActivated.addListener.mock.calls[ 0 ][ 0 ] );
            }

            it( 'should stop without capturing when another tab is active before a tile', async () => {
                mockScreenshotExecution( { scrollX: 3, scrollY: 120 } );
                chrome.tabs.get
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValue( { id: 123, windowId: 456, active: false } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( getExecutedFunctionNames().slice( -3 ) ).toEqual( [
                    'restoreStickyElementsForScreenshot',
                    'scrollPageForScreenshot',
                    'renderCaptureNotice'
                ] );
                expect( chrome.scripting.executeScript ).toHaveBeenCalledWith( expect.objectContaining( {
                    target: { tabId: 123, frameIds: [ 0 ] },
                    args: [ 3, 120 ]
                } ) );
                expect( chrome.scripting.executeScript ).toHaveBeenLastCalledWith( expect.objectContaining( {
                    target: { tabId: 123, frameIds: [ 0 ] },
                    args: [ expect.any( String ), response.error ]
                } ) );
            } );

            it( 'should discard a tile when the user switches away and back while it is recorded', async () => {
                mockScreenshotExecution();
                chrome.tabs.captureVisibleTab.mockImplementation( async () => {
                    const [ handleActivated ] = chrome.tabs.onActivated.addListener.mock.calls[ 0 ];
                    handleActivated( { tabId: 999, windowId: 456 } );
                    handleActivated( { tabId: 123, windowId: 456 } );
                    return 'data:image/png;base64,other-tab';
                } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
            } );

            it( 'should explain a tab switch even when the browser refuses to capture the new tab', async () => {
                mockScreenshotExecution();
                chrome.tabs.get
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValue( { id: 123, windowId: 456, active: false } );
                chrome.tabs.captureVisibleTab.mockRejectedValue( new Error( 'Cannot access contents of url' ) );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
            } );

            it( 'should stop when the captured tab moves to another window', async () => {
                mockScreenshotExecution();
                chrome.tabs.get.mockResolvedValue( { id: 123, windowId: 789, active: true } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
                expect( chrome.tabs.captureVisibleTab ).not.toHaveBeenCalled();
            } );

            it( 'should stop when the captured tab is closed', async () => {
                mockScreenshotExecution();
                chrome.tabs.get.mockRejectedValue( new Error( 'No tab with id: 123.' ) );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'the tab was closed' );
                expect( chrome.tabs.captureVisibleTab ).not.toHaveBeenCalled();
            } );

            it( 'should keep capturing when a tab changes in a different window', async () => {
                mockScreenshotExecution();
                chrome.tabs.captureVisibleTab.mockImplementation( async () => {
                    const [ handleActivated ] = chrome.tabs.onActivated.addListener.mock.calls[ 0 ];
                    handleActivated( { tabId: 999, windowId: 457 } );
                    return 'data:image/png;base64,tile';
                } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( response ).toEqual( expect.objectContaining( { success: true, tileCount: 3 } ) );
            } );

            it( 'should surface other capture failures and still restore the page', async () => {
                mockScreenshotExecution();
                chrome.tabs.captureVisibleTab.mockRejectedValue( new Error( 'Image readback failed' ) );

                await expect( handleMessage( { type: 'captureScreenshot', mode: 'full-page' } ) )
                    .rejects.toThrow( 'Image readback failed' );
                expect( getExecutedFunctionNames() ).toContain( 'restoreStickyElementsForScreenshot' );
                expect( getExecutedFunctionNames() ).not.toContain( 'renderCaptureNotice' );
            } );

            function getSavedCaptureStatuses() {
                return chrome.storage.session.set.mock.calls.map( ( [ { captureStatus } ] ) => captureStatus );
            }

            it( 'should report progress for each tile and clear it when the capture is saved', async () => {
                mockScreenshotExecution();

                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                const running = { state: 'running', tabId: 123, url: 'https://example.com/page', mode: 'full-page', frameId: 0 };
                expect( getSavedCaptureStatuses() ).toEqual( [
                    { ...running, phase: 'starting' },
                    { ...running, phase: 'capturing', position: 1, total: 3 },
                    { ...running, phase: 'capturing', position: 2, total: 3 },
                    { ...running, phase: 'capturing', position: 3, total: 3 },
                    { ...running, phase: 'saving' }
                ] );
                expect( chrome.storage.session.remove ).toHaveBeenCalledWith( 'captureStatus' );
            } );

            it( 'should keep the reason a capture stopped for the popup', async () => {
                mockScreenshotExecution();
                chrome.tabs.get.mockResolvedValue( { id: 123, windowId: 456, active: false } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( getSavedCaptureStatuses().at( -1 ) ).toEqual( {
                    state: 'failed',
                    tabId: 123,
                    url: 'https://example.com/page',
                    mode: 'full-page',
                    reason: 'tab-switched',
                    message: response.error
                } );
            } );

            it.each( [
                [ 'too-large', { scrollHeight: 40000 }, null ],
                [ 'not-allowed', {}, 'Cannot access contents of url' ],
                [ 'failed', {}, 'Image readback failed' ]
            ] )( 'should record %s as the reason for a failure', async ( reason, metrics, captureError ) => {
                mockScreenshotExecution( metrics );
                if ( captureError ) chrome.tabs.captureVisibleTab.mockRejectedValue( new Error( captureError ) );

                await expect( handleMessage( { type: 'captureScreenshot', mode: 'full-page' } ) ).rejects.toThrow();

                expect( getSavedCaptureStatuses().at( -1 ) ).toEqual( expect.objectContaining( { state: 'failed', reason } ) );
            } );

            it( 'should stop when cancelled, restore the page, and save nothing', async () => {
                mockScreenshotExecution();
                let cancelResponse;
                chrome.tabs.captureVisibleTab.mockImplementation( async () => {
                    cancelResponse = await handleMessage( { type: 'cancelCapture' } );
                    return 'data:image/png;base64,tile';
                } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( cancelResponse ).toEqual( { success: true } );
                expectStoppedCapture( response, 'cancelled' );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( getExecutedFunctionNames() ).toContain( 'restoreStickyElementsForScreenshot' );
                expect( getExecutedFunctionNames() ).not.toContain( 'renderCaptureNotice' );
                expect( getSavedCaptureStatuses().at( -1 ).phase ).toBe( 'cancelling' );
                expect( chrome.storage.session.remove ).toHaveBeenCalledWith( 'captureStatus' );
            } );

            it( 'should refuse to cancel when nothing is being captured', async () => {
                await expect( handleMessage( { type: 'cancelCapture' } ) )
                    .resolves.toEqual( { success: false, error: 'No capture is running.' } );
            } );

            it( 'should refuse a second capture while one is running', async () => {
                mockScreenshotExecution();
                let secondResponse;
                chrome.tabs.captureVisibleTab.mockImplementationOnce( async () => {
                    secondResponse = await handleMessage( { type: 'captureScreenshot', mode: 'visible-area' } );
                    return 'data:image/png;base64,tile';
                } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( response.success ).toBe( true );
                expect( secondResponse ).toEqual( { success: false, error: 'Another capture is already running.' } );
            } );

            it( 'should capture only the visible area without scrolling or joining', async () => {
                mockScreenshotExecution();
                chrome.tabs.query.mockResolvedValue( [
                    { id: 123, windowId: 456, index: 4, url: 'https://example.com/page', title: 'Visible Page' }
                ] );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'visible-area' } );

                expect( response ).toEqual( expect.objectContaining( { success: true, tileCount: 1 } ) );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( getExecutedFunctionNames() ).toEqual( [ 'removeCaptureNotice', 'watchCaptureFromPage' ] );
                expect( chrome.runtime.sendMessage ).not.toHaveBeenCalled();
                await expect( getTemporaryScreenshot( response.screenshotId ) )
                    .resolves.toEqual( expect.objectContaining( { title: 'Visible Page' } ) );
            } );

            it( 'should discard a visible area capture when the user switches tabs', async () => {
                mockScreenshotExecution();
                chrome.tabs.get
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValue( { id: 123, windowId: 456, active: false } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'visible-area' } );

                expectStoppedCapture( response, 'you switched tabs' );
            } );

            it( 'should reject an unknown capture mode', async () => {
                await expect( handleMessage( { type: 'captureScreenshot', mode: 'toString' } ) )
                    .resolves.toEqual( { success: false, error: 'Unknown capture mode' } );
            } );

            it( 'should reject browser pages before capture', async () => {
                chrome.tabs.query.mockResolvedValue( [
                    { id: 123, windowId: 456, url: 'chrome://extensions' }
                ] );

                await expect( handleMessage( { type: 'captureScreenshot', mode: 'full-page' } ) )
                    .rejects.toThrow( 'Cannot capture browser pages' );
                expect( chrome.tabs.captureVisibleTab ).not.toHaveBeenCalled();
            } );

            it( 'should build overlapping scroll positions for tall pages', () => {
                expect( buildScrollPositions( 1000, 500 ) ).toEqual( [ 0, 250, 500 ] );
            } );

        } );
    } );

    describe( 'Storage Error Handling', () => {
        describe( 'getBlockedUrls storage errors', () => {
            it( 'should return cached data when storage.get fails', async () => {
                // First, populate the cache with a successful call
                chrome.storage.sync.get.mockResolvedValueOnce( {
                    blockedUrls: [ 'cached-url.com' ]
                } );
                await getBlockedUrls();

                // Now simulate a storage error
                chrome.storage.sync.get.mockRejectedValueOnce( new Error( 'Storage unavailable' ) );

                const result = await getBlockedUrls();

                expect( result ).toEqual( [ 'cached-url.com' ] );
            } );

            it( 'should log error when storage.get fails', async () => {
                chrome.storage.sync.get.mockRejectedValue( new Error( 'Storage unavailable' ) );

                await getBlockedUrls();

                expect( console.error ).toHaveBeenCalledWith(
                    'Service Worker: Error retrieving blocked URLs:',
                    expect.any( Error )
                );
            } );

            it( 'should return empty array when storage fails and cache is empty', async () => {
                // Clear any cached data by getting empty storage first
                chrome.storage.sync.get.mockResolvedValueOnce( { blockedUrls: [] } );
                await getBlockedUrls();

                // Now simulate a storage error
                chrome.storage.sync.get.mockRejectedValueOnce( new Error( 'Storage unavailable' ) );

                const result = await getBlockedUrls();

                expect( result ).toEqual( [] );
            } );
        } );

        describe( 'saveBlockedUrls storage errors', () => {
            it( 'should throw error when storage.set fails', async () => {
                chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage full' ) );

                await expect( saveBlockedUrls( [ 'youtube.com' ] ) ).rejects.toThrow( 'Storage full' );
            } );

            it( 'should log error when storage.set fails', async () => {
                chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage full' ) );

                try {
                    await saveBlockedUrls( [ 'youtube.com' ] );
                } catch ( e ) {
                    // Expected to throw
                }

                expect( console.error ).toHaveBeenCalledWith(
                    'Service Worker: Error saving blocked URLs:',
                    expect.any( Error )
                );
            } );

            it( 'should update cache even when storage.set fails', async () => {
                chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage full' ) );

                try {
                    await saveBlockedUrls( [ 'new-url.com' ] );
                } catch ( e ) {
                    // Expected to throw
                }

                // Verify cache was updated by checking getBlockedUrls returns cached data
                chrome.storage.sync.get.mockRejectedValue( new Error( 'Storage unavailable' ) );
                const result = await getBlockedUrls();

                expect( result ).toEqual( [ 'new-url.com' ] );
            } );
        } );

        describe( 'handleMessage storage errors', () => {
            it( 'should throw error during addUrl when storage fails', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [] } );
                chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage full' ) );

                // handleMessage throws the error, which is caught by the message listener
                await expect( handleMessage( { type: 'addUrl', url: 'youtube.com' } ) )
                    .rejects.toThrow( 'Storage full' );
            } );

            it( 'should throw error during removeUrl when storage fails', async () => {
                chrome.storage.sync.get.mockResolvedValue( { blockedUrls: [ 'youtube.com' ] } );
                chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage full' ) );

                // handleMessage throws the error, which is caught by the message listener
                await expect( handleMessage( { type: 'removeUrl', url: 'youtube.com' } ) )
                    .rejects.toThrow( 'Storage full' );
            } );

            it( 'should handle storage error during getBlockedUrls message', async () => {
                // First populate cache
                chrome.storage.sync.get.mockResolvedValueOnce( { blockedUrls: [ 'cached.com' ] } );
                await getBlockedUrls();

                // Now fail storage
                chrome.storage.sync.get.mockRejectedValueOnce( new Error( 'Storage unavailable' ) );

                const response = await handleMessage( { type: 'getBlockedUrls' } );

                // Should still succeed with cached data
                expect( response.success ).toBe( true );
                expect( response.urls ).toEqual( [ 'cached.com' ] );
            } );
        } );
    } );

    describe( 'Screenshot Sticky Element Handling', () => {
        it( 'should preserve top pinned headers on first tile and hide them later', () => {
            Object.defineProperty( window, 'innerWidth', { configurable: true, value: 1000 } );
            Object.defineProperty( window, 'innerHeight', { configurable: true, value: 800 } );

            const header = document.createElement( 'div' );
            header.style.position = 'fixed';
            header.style.top = '0px';
            header.style.left = '0px';
            header.style.width = '1000px';
            header.style.height = '32px';
            header.getBoundingClientRect = () => ( {
                top: 0,
                bottom: 32,
                left: 0,
                right: 1000,
                width: 1000,
                height: 32
            } );
            document.body.appendChild( header );

            prepareStickyElementsForScreenshot( 0, 120 );
            expect( setStickyElementsForScreenshot( 'first' ) ).toEqual( { normalizedCount: 1 } );
            expect( header.style.position ).toBe( 'fixed' );
            expect( header.style.visibility ).toBe( '' );

            setStickyElementsForScreenshot( 'middle' );
            expect( header.style.position ).toBe( 'fixed' );
            expect( header.style.visibility ).toBe( 'hidden' );

            expect( restoreStickyElementsForScreenshot() ).toEqual( { restoredCount: 1, scrollX: 0, scrollY: 120 } );
            expect( header.style.position ).toBe( 'fixed' );
            expect( header.style.visibility ).toBe( '' );
        } );
    } );

    describe( 'Capture Notice', () => {
        const noticeId = 'capture-notice';

        function setVisibility( value ) {
            Object.defineProperty( document, 'visibilityState', { configurable: true, value } );
        }

        beforeEach( () => {
            jest.useFakeTimers();
        } );

        afterEach( () => {
            removeCaptureNotice( noticeId );
            delete document.visibilityState;
            jest.useRealTimers();
        } );

        it( 'should keep the notice until the user has returned to the page', () => {
            setVisibility( 'hidden' );
            renderCaptureNotice( noticeId, 'Capture stopped' );
            jest.advanceTimersByTime( 60000 );
            const notice = document.getElementById( noticeId );
            expect( notice.shadowRoot.textContent ).toContain( 'Capture stopped' );

            setVisibility( 'visible' );
            document.dispatchEvent( new Event( 'visibilitychange' ) );
            jest.advanceTimersByTime( 9999 );
            expect( document.getElementById( noticeId ) ).toBe( notice );
            jest.advanceTimersByTime( 1 );
            expect( document.getElementById( noticeId ) ).toBeNull();
        } );

        it( 'should replace an earlier notice and close when dismissed', () => {
            renderCaptureNotice( noticeId, 'First' );
            renderCaptureNotice( noticeId, 'Second' );

            expect( document.querySelectorAll( `#${noticeId}` ) ).toHaveLength( 1 );
            document.getElementById( noticeId ).shadowRoot.querySelector( 'button' ).click();
            expect( document.getElementById( noticeId ) ).toBeNull();
        } );

        it( 'should remove an existing notice', () => {
            renderCaptureNotice( noticeId, 'Capture stopped' );
            removeCaptureNotice( noticeId );
            expect( document.getElementById( noticeId ) ).toBeNull();
        } );
    } );

    describe( 'A capture lost because the worker stopped', () => {
        const page = { tabId: 123, url: 'https://example.com/page', mode: 'full-page' };
        const running = { ...page, state: 'running', phase: 'capturing', frameId: 5, position: 2, total: 9 };
        const getExecuted = () => chrome.scripting.executeScript.mock.calls.map( ( [ { target, func, args } ] ) => [ func.name, target.frameIds[ 0 ], args ] );

        function leaveStatus( captureStatus ) {
            chrome.storage.session.get.mockResolvedValue( { captureStatus } );
            chrome.scripting.executeScript.mockImplementation( async ( { func } ) => [
                { result: func.name === 'restoreStickyElementsForScreenshot' ? { restoredCount: 1, scrollX: 4, scrollY: 120 } : {} }
            ] );
        }

        it( 'should put the page back, say so on the page and keep the reason for the popup', async () => {
            leaveStatus( running );
            await endLostCapture();

            const message = expect.stringContaining( 'Capture stopped' );
            expect( getExecuted() ).toEqual( [
                [ 'restoreStickyElementsForScreenshot', 5, [] ],
                [ 'scrollPageForScreenshot', 5, [ 4, 120 ] ],
                [ 'renderCaptureNotice', 0, [ expect.any( String ), message ] ]
            ] );
            expect( chrome.storage.session.set.mock.calls ).toEqual( [ [ { captureStatus: { ...page, state: 'failed', reason: 'lost', message } } ] ] );
        } );

        it( 'should not scroll a page that was not changed', async () => {
            leaveStatus( { ...running, phase: 'saving' } );
            chrome.scripting.executeScript.mockResolvedValue( [ { result: { restoredCount: 0 } } ] );
            await endLostCapture();
            expect( getExecuted().map( ( [ name ] ) => name ) ).toEqual( [ 'restoreStickyElementsForScreenshot', 'renderCaptureNotice' ] );
        } );

        it( 'should only put the page back when the capture was being cancelled', async () => {
            leaveStatus( { ...running, phase: 'cancelling' } );
            await endLostCapture();
            expect( getExecuted().map( ( [ name ] ) => name ) ).toEqual( [ 'restoreStickyElementsForScreenshot', 'scrollPageForScreenshot' ] );
            expect( chrome.storage.session.remove ).toHaveBeenCalledWith( 'captureStatus' );
            expect( chrome.storage.session.set ).not.toHaveBeenCalled();
        } );

        it( 'should still keep the reason when the page is gone or does not answer', async () => {
            jest.useFakeTimers();
            jest.spyOn( console, 'warn' ).mockImplementation( () => { } );
            leaveStatus( running );
            chrome.scripting.executeScript.mockReturnValue( new Promise( () => { } ) );
            const ended = endLostCapture();
            await jest.advanceTimersByTimeAsync( 2000 );
            await ended;
            expect( chrome.storage.session.set ).toHaveBeenCalledWith( { captureStatus: expect.objectContaining( { reason: 'lost' } ) } );
            console.warn.mockRestore();
            jest.useRealTimers();
        } );

        it.each( [
            [ 'an image waiting to be downloaded', { state: 'failed', fallbackDownloadId: 'lost' }, 1 ],
            [ 'an ordinary failure', { state: 'failed' }, 0 ],
            [ 'nothing', undefined, 0 ]
        ] )( 'should handle the leftover status of %s', async ( _name, captureStatus, times ) => {
            leaveStatus( captureStatus );
            await endLostCapture();
            expect( chrome.storage.session.remove ).toHaveBeenCalledTimes( times );
            expect( chrome.scripting.executeScript ).not.toHaveBeenCalled();
        } );

        it( 'should have the page check on its capture until it is over', async () => {
            jest.useFakeTimers();
            chrome.runtime.id = 'test';
            chrome.runtime.sendMessage
                .mockResolvedValueOnce( { success: true, isCapturing: true } )
                .mockRejectedValueOnce( new Error( 'The message port closed before a response was received.' ) )
                .mockResolvedValue( { success: true, isCapturing: false } );
            watchCaptureFromPage();
            await jest.advanceTimersByTimeAsync( 20000 );
            expect( chrome.runtime.sendMessage.mock.calls ).toEqual( Array( 3 ).fill( [ { type: 'checkCapture' } ] ) );
            delete chrome.runtime.id;
            jest.useRealTimers();
        } );

        it( 'should answer whether a capture is running', async () => {
            await expect( handleMessage( { type: 'checkCapture' } ) ).resolves.toEqual( { success: true, isCapturing: false } );
        } );
    } );

    describe( 'Initialization Behavior', () => {
        it( 'should load blocked URLs from storage on initialize', async () => {
            chrome.storage.sync.get.mockResolvedValue( {
                blockedUrls: [ 'youtube.com', 'twitter.com' ]
            } );

            await initialize();

            expect( chrome.storage.sync.get ).toHaveBeenCalledWith( [ 'blockedUrls' ] );
        } );

        it( 'should handle storage error during initialization gracefully', async () => {
            chrome.storage.sync.get.mockRejectedValue( new Error( 'Storage unavailable' ) );

            await initialize();

            // Error is logged by getBlockedUrls, not initialize
            expect( console.error ).toHaveBeenCalledWith(
                'Service Worker: Error retrieving blocked URLs:',
                expect.any( Error )
            );
        } );

        it( 'should not throw when initialization fails', async () => {
            chrome.storage.sync.get.mockRejectedValue( new Error( 'Storage unavailable' ) );

            await expect( initialize() ).resolves.not.toThrow();
        } );

        it( 'should populate cache after successful initialization', async () => {
            chrome.storage.sync.get.mockResolvedValueOnce( {
                blockedUrls: [ 'initialized-url.com' ]
            } );

            await initialize();

            // Simulate storage failure to verify cache was populated
            chrome.storage.sync.get.mockRejectedValueOnce( new Error( 'Storage unavailable' ) );
            const result = await getBlockedUrls();

            expect( result ).toEqual( [ 'initialized-url.com' ] );
        } );
    } );

} );
