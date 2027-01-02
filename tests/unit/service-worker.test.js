const {
    getBlockedUrls,
    saveBlockedUrls,
    handleMessage,
    initialize,
    convertDarkModeSchedule,
    endLostCapture,
    watchCaptureFromPage,
    buildScrollPositions,
    isExpectedPermissionError,
    renderCaptureNotice,
    removeCaptureNotice
} = require( '../../src/service-worker' );
const screenshotStore = require( '../../src/screenshot-store' );
const { createFakePage, shortenWaits } = require( '../helpers/fake-page' );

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
            function mockCapture( options ) {
                const page = createFakePage( options );
                shortenWaits();
                chrome.tabs.query.mockResolvedValue( [
                    { id: 123, windowId: 456, index: 4, url: 'https://example.com/page', title: 'Tab Title' }
                ] );
                chrome.webNavigation.getAllFrames.mockResolvedValue( [ { frameId: 0, parentFrameId: -1 } ] );
                chrome.scripting.executeScript.mockImplementation( page.execute );
                chrome.tabs.get.mockResolvedValue( { id: 123, windowId: 456, active: true } );
                chrome.tabs.captureVisibleTab.mockResolvedValue( 'data:image/png;base64,tile' );
                chrome.runtime.getContexts.mockResolvedValue( [] );
                chrome.offscreen.createDocument.mockResolvedValue( undefined );
                chrome.runtime.sendMessage.mockResolvedValue( {
                    success: true,
                    dataUrl: 'data:image/png;base64,stitched'
                } );
                chrome.tabs.create.mockResolvedValue( { id: 789 } );
                return page;
            }

            const getStitched = () => chrome.runtime.sendMessage.mock.calls.find( ( [ { type } ] ) => type === 'stitchScreenshotTiles' )[ 0 ].payload;

            it( 'should capture, stitch, store, and open screenshot review tab', async () => {
                mockCapture();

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

                const saved = await screenshotStore.getScreenshotLibraryItem( response.screenshotId );
                expect( [ saved.title, saved.originalBlob.type, saved.originalBlob.size ] ).toEqual( [ 'Test Page', 'image/png', atob( 'stitched' ).length ] );
            } );

            it( 'should remember which site was captured, but not the page address', async () => {
                mockCapture();

                const { screenshotId } = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                const item = await screenshotStore.getScreenshotLibraryItem( screenshotId );
                expect( item.hostname ).toBe( 'example.com' );
                expect( JSON.stringify( item ) ).not.toContain( 'example.com/page' );
            } );

            it.each( [
                [ 'with the capture time', {}, '[2026-05-25 11.26.07 AM] Test Page.png' ],
                [ 'without it when switched off', { screenshotIncludeTimestamp: false }, 'Test Page.png' ]
            ] )( 'should name a screenshot that could not be saved %s', async ( name, settings, filename ) => {
                mockCapture();
                jest.spyOn( Date, 'now' ).mockReturnValue( new Date( 2026, 4, 25, 11, 26, 7 ).getTime() );
                jest.spyOn( screenshotStore, 'createScreenshotLibraryItem' ).mockRejectedValueOnce( new Error( 'Disk full' ) );
                chrome.storage.local.get.mockResolvedValue( settings );

                const { fallbackDownloadId } = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );
                await handleMessage( { type: 'downloadCapturedScreenshotFallback', fallbackDownloadId } );

                expect( chrome.downloads.download ).toHaveBeenCalledWith( expect.objectContaining( { filename } ) );
            } );

            it( 'should join the pieces from where the page really was, each with its own area', async () => {
                mockCapture( { scrollHeight: 1000 } );
                const area = { left: 0, top: 0, right: 800, bottom: 500 };

                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( getStitched().tiles.map( ( { y, area: own } ) => [ y, own ] ) ).toEqual( [ [ 0, area ], [ 250, area ], [ 500, area ] ] );
            } );

            it( 'should capture the frame that scrolls, from where it is on screen', async () => {
                const page = mockCapture( { frameId: 5, title: 'Users', unreachable: [ 9 ] } );
                chrome.webNavigation.getAllFrames.mockResolvedValue( [
                    { frameId: 0, parentFrameId: -1 }, { frameId: 5, parentFrameId: 0 }, { frameId: 9, parentFrameId: 0 }
                ] );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( response ).toEqual( expect.objectContaining( { success: true, tileCount: 3 } ) );
                expect( new Set( page.getFrames( 'showPart' ) ) ).toEqual( new Set( [ 5 ] ) );
                expect( page.getFrames( 'restoreCapturedPage' ) ).toEqual( [ 0, 5 ] );
                expect( page.getFrames( 'watchCaptureFromPage' ) ).toEqual( [ 0, 5 ] );
                expect( getStitched().metrics ).toEqual( expect.objectContaining( {
                    title: 'Users', usesElementScroll: true, scrollContainerTop: 100, scrollContainerBottom: 600,
                    captureScrollHeight: 1000, scrollHeight: 1200, scrollWidth: 800
                } ) );
            } );

            async function captureNote() {
                const { screenshotId } = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );
                return ( await screenshotStore.getScreenshotLibraryItem( screenshotId ) ).note;
            }

            it( 'should follow a list that loads more, and add no note when it ends', async () => {
                mockCapture( { growTo: ( { y, scrollHeight } ) => ( y + 500 >= scrollHeight && scrollHeight < 3000 ? scrollHeight + 1000 : null ) } );
                await expect( captureNote() ).resolves.toBeUndefined();
                expect( getStitched().metrics.captureScrollHeight ).toBe( 3000 );
            } );

            it( 'should stop at the limit when a list never ends, and say so', async () => {
                mockCapture( { growTo: ( { y, scrollHeight } ) => ( y + 1500 >= scrollHeight ? scrollHeight + 5000 : null ) } );
                await expect( captureNote() ).resolves.toBe( 'cut-short' );
                expect( getStitched().metrics.captureScrollHeight ).toBe( 20000 );
            } );

            it( 'should finish and say so when the page stops scrolling before its end', async () => {
                mockCapture( { scrollHeight: 2000, maxY: 400 } );
                await expect( captureNote() ).resolves.toBe( 'stopped-scrolling' );
                expect( getStitched().metrics.captureScrollHeight ).toBe( 900 );
            } );

            it.each( [
                [ 'where the frame is', { readFrame: () => ( { isFound: false } ) } ],
                [ 'the size of the frame', { readFrame: () => ( { isFound: true, viewport: { width: 800, height: 700 }, box: { left: 0, top: 0, right: 400, bottom: 250 }, visibleBox: { left: 0, top: 0, right: 400, bottom: 250 } } ) } ]
            ] )( 'should save the visible part and say so when it is not sure of %s', async ( _name, answers ) => {
                const page = mockCapture( { frameId: 5, answers } );
                chrome.webNavigation.getAllFrames.mockResolvedValue( [ { frameId: 0, parentFrameId: -1 }, { frameId: 5, parentFrameId: 0 } ] );
                await expect( captureNote() ).resolves.toBe( 'visible-only' );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( chrome.runtime.sendMessage ).not.toHaveBeenCalled();
                expect( page.getNames() ).not.toContain( 'showPart' );
                expect( page.getFrames( 'restoreCapturedPage' ) ).toEqual( [ 0, 5 ] );
            } );

            it.each( [
                [ 'stops answering', { showPart: () => { throw new Error( 'Frame was removed' ); } } ],
                [ 'returns nothing', { showPart: () => null } ],
                [ 'is resized', {} ]
            ] )( 'should save nothing and put the page back when it %s partway through', async ( name, answers ) => {
                const page = mockCapture( { answers } );
                if ( name === 'is resized' ) {
                    chrome.tabs.captureVisibleTab.mockImplementation( async () => {
                        chrome.scripting.executeScript.mockImplementation( async script => {
                            const [ { result } ] = await page.execute( script );
                            return [ { result: result.viewport ? { ...result, viewport: { width: 700, height: 500 } } : result } ];
                        } );
                        return 'data:image/png;base64,tile';
                    } );
                }
                await expect( handleMessage( { type: 'captureScreenshot', mode: 'full-page' } ) ).rejects.toThrow( 'the page changed' );
                expect( getSavedCaptureStatuses().at( -1 ) ).toEqual( expect.objectContaining( { state: 'failed', reason: 'page-changed' } ) );
                expect( page.getFrames( 'restoreCapturedPage' ) ).toEqual( [ 0 ] );
                expect( chrome.tabs.create ).not.toHaveBeenCalled();
            } );

            it( 'should start with the page as it stands, then bring a list that the window cuts off into view', async () => {
                const box = { left: 0, top: 200, right: 800, bottom: 500 };
                const page = mockCapture( { box, isWindow: false, answers: { reveal: () => { box.top = 0; return {}; } } } );
                const { execute } = page;
                chrome.scripting.executeScript.mockImplementation( async script => {
                    const answer = await execute( script );
                    const { result } = answer[ 0 ];
                    return result.box ? [ { result: { ...result, box: { ...box }, contentTop: box.top, contentBottom: box.top + 450, isAtEnd: page.y >= 1000 - 450 } } ] : answer;
                } );
                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );
                const { tiles, metrics } = getStitched();
                expect( tiles[ 0 ].area.top ).toBe( 200 );
                expect( tiles.slice( 1 ).every( ( { area } ) => area.top === 0 ) ).toBe( true );
                expect( metrics.scrollContainerTop ).toBe( 200 );
            } );

            it( 'should tell the joiner how tall the bars at the end are', async () => {
                const page = mockCapture();
                page.endPartsHeight = 60;
                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );
                expect( getStitched().tiles.map( ( { endPartsHeight } ) => endPartsHeight ) ).toEqual( [ 0, 0, 60 ] );
            } );

            it( 'should keep the note in the message when the screenshot could not be saved', async () => {
                mockCapture( { scrollHeight: 2000, maxY: 400 } );
                jest.spyOn( screenshotStore, 'createScreenshotLibraryItem' ).mockRejectedValueOnce( new Error( 'Disk full' ) );
                const { error } = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );
                expect( error ).toBe( `Failed to save screenshot to the library. ${screenshotStore.CAPTURE_NOTES[ 'stopped-scrolling' ]}` );
            } );

            function getExecutedFunctionNames() {
                return chrome.scripting.executeScript.mock.calls.map( ( [ { func, files } ] ) => func?.name ?? files[ 0 ] );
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
                mockCapture();
                chrome.tabs.get
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValue( { id: 123, windowId: 456, active: false } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( getExecutedFunctionNames().slice( -2 ) ).toEqual( [ 'restoreCapturedPage', 'renderCaptureNotice' ] );
                expect( chrome.scripting.executeScript ).toHaveBeenLastCalledWith( expect.objectContaining( {
                    target: { tabId: 123, frameIds: [ 0 ] },
                    args: [ expect.any( String ), response.error ]
                } ) );
            } );

            it( 'should discard a tile when the user switches away and back while it is recorded', async () => {
                mockCapture();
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
                mockCapture();
                chrome.tabs.get
                    .mockResolvedValueOnce( { id: 123, windowId: 456, active: true } )
                    .mockResolvedValue( { id: 123, windowId: 456, active: false } );
                chrome.tabs.captureVisibleTab.mockRejectedValue( new Error( 'Cannot access contents of url' ) );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
            } );

            it( 'should stop when the captured tab moves to another window', async () => {
                mockCapture();
                chrome.tabs.get.mockResolvedValue( { id: 123, windowId: 789, active: true } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'you switched tabs' );
                expect( chrome.tabs.captureVisibleTab ).not.toHaveBeenCalled();
            } );

            it( 'should stop when the captured tab is closed', async () => {
                mockCapture();
                chrome.tabs.get.mockRejectedValue( new Error( 'No tab with id: 123.' ) );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expectStoppedCapture( response, 'the tab was closed' );
                expect( chrome.tabs.captureVisibleTab ).not.toHaveBeenCalled();
            } );

            it( 'should keep capturing when a tab changes in a different window', async () => {
                mockCapture();
                chrome.tabs.captureVisibleTab.mockImplementation( async () => {
                    const [ handleActivated ] = chrome.tabs.onActivated.addListener.mock.calls[ 0 ];
                    handleActivated( { tabId: 999, windowId: 457 } );
                    return 'data:image/png;base64,tile';
                } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( response ).toEqual( expect.objectContaining( { success: true, tileCount: 3 } ) );
            } );

            it( 'should surface other capture failures and still restore the page', async () => {
                mockCapture();
                chrome.tabs.captureVisibleTab.mockRejectedValue( new Error( 'Image readback failed' ) );

                await expect( handleMessage( { type: 'captureScreenshot', mode: 'full-page' } ) )
                    .rejects.toThrow( 'Image readback failed' );
                expect( getExecutedFunctionNames() ).toContain( 'restoreCapturedPage' );
                expect( getExecutedFunctionNames() ).not.toContain( 'renderCaptureNotice' );
            } );

            function getSavedCaptureStatuses() {
                return chrome.storage.session.set.mock.calls.map( ( [ { captureStatus } ] ) => captureStatus );
            }

            it( 'should report progress for each tile and clear it when the capture is saved', async () => {
                mockCapture();

                await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                const running = { state: 'running', tabId: 123, url: 'https://example.com/page', mode: 'full-page', frameIds: [ 0 ] };
                expect( getSavedCaptureStatuses() ).toEqual( [
                    { ...running, phase: 'starting' },
                    { ...running, phase: 'starting' },
                    { ...running, phase: 'capturing', position: 1, total: 3 },
                    { ...running, phase: 'capturing', position: 2, total: 3 },
                    { ...running, phase: 'capturing', position: 3, total: 3 },
                    { ...running, phase: 'saving' }
                ] );
                expect( chrome.storage.session.remove ).toHaveBeenCalledWith( 'captureStatus' );
            } );

            it( 'should keep the reason a capture stopped for the popup', async () => {
                mockCapture();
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
            ] )( 'should record %s as the reason for a failure', async ( reason, options, captureError ) => {
                mockCapture( options );
                if ( captureError ) chrome.tabs.captureVisibleTab.mockRejectedValue( new Error( captureError ) );

                await expect( handleMessage( { type: 'captureScreenshot', mode: 'full-page' } ) ).rejects.toThrow();

                expect( getSavedCaptureStatuses().at( -1 ) ).toEqual( expect.objectContaining( { state: 'failed', reason } ) );
            } );

            it( 'should stop when cancelled, restore the page, and save nothing', async () => {
                mockCapture();
                let cancelResponse;
                chrome.tabs.captureVisibleTab.mockImplementation( async () => {
                    cancelResponse = await handleMessage( { type: 'cancelCapture' } );
                    return 'data:image/png;base64,tile';
                } );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'full-page' } );

                expect( cancelResponse ).toEqual( { success: true } );
                expectStoppedCapture( response, 'cancelled' );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( getExecutedFunctionNames() ).toContain( 'restoreCapturedPage' );
                expect( getExecutedFunctionNames() ).not.toContain( 'renderCaptureNotice' );
                expect( getSavedCaptureStatuses().at( -1 ).phase ).toBe( 'cancelling' );
                expect( chrome.storage.session.remove ).toHaveBeenCalledWith( 'captureStatus' );
            } );

            it( 'should refuse to cancel when nothing is being captured', async () => {
                await expect( handleMessage( { type: 'cancelCapture' } ) )
                    .resolves.toEqual( { success: false, error: 'No capture is running.' } );
            } );

            it( 'should refuse a second capture while one is running', async () => {
                mockCapture();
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
                mockCapture();
                chrome.tabs.query.mockResolvedValue( [
                    { id: 123, windowId: 456, index: 4, url: 'https://example.com/page', title: 'Visible Page' }
                ] );

                const response = await handleMessage( { type: 'captureScreenshot', mode: 'visible-area' } );

                expect( response ).toEqual( expect.objectContaining( { success: true, tileCount: 1 } ) );
                expect( chrome.tabs.captureVisibleTab ).toHaveBeenCalledTimes( 1 );
                expect( getExecutedFunctionNames() ).toEqual( [ 'removeCaptureNotice', 'watchCaptureFromPage' ] );
                expect( chrome.runtime.sendMessage ).not.toHaveBeenCalled();
                await expect( screenshotStore.getScreenshotLibraryItem( response.screenshotId ) )
                    .resolves.toEqual( expect.objectContaining( { title: 'Visible Page' } ) );
            } );

            it( 'should discard a visible area capture when the user switches tabs', async () => {
                mockCapture();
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
        const running = { ...page, state: 'running', phase: 'capturing', frameIds: [ 0, 5 ], position: 2, total: 9 };
        const getExecuted = () => chrome.scripting.executeScript.mock.calls.map( ( [ { target, func, args } ] ) => [ func.name, target.frameIds[ 0 ], args ] );

        function leaveStatus( captureStatus ) {
            chrome.storage.session.get.mockResolvedValue( { captureStatus } );
            chrome.scripting.executeScript.mockResolvedValue( [ { result: {} } ] );
        }

        it( 'should put the page back, say so on the page and keep the reason for the popup', async () => {
            leaveStatus( running );
            await endLostCapture();

            const message = expect.stringContaining( 'Capture stopped' );
            expect( getExecuted() ).toEqual( [
                [ 'restoreCapturedPage', 0, undefined ],
                [ 'restoreCapturedPage', 5, undefined ],
                [ 'renderCaptureNotice', 0, [ expect.any( String ), message ] ]
            ] );
            expect( chrome.storage.session.set.mock.calls ).toEqual( [ [ { captureStatus: { ...page, state: 'failed', reason: 'lost', message } } ] ] );
        } );

        it( 'should only put the page back when the capture was being cancelled', async () => {
            leaveStatus( { ...running, phase: 'cancelling' } );
            await endLostCapture();
            expect( getExecuted().map( ( [ name ] ) => name ) ).toEqual( [ 'restoreCapturedPage', 'restoreCapturedPage' ] );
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
            globalThis.InfinityGauntletPageCapture = { restore: jest.fn() };
            watchCaptureFromPage();
            await jest.advanceTimersByTimeAsync( 4000 );
            expect( globalThis.InfinityGauntletPageCapture.restore ).not.toHaveBeenCalled();
            await jest.advanceTimersByTimeAsync( 16000 );
            expect( globalThis.InfinityGauntletPageCapture.restore ).toHaveBeenCalledTimes( 1 );
            expect( chrome.runtime.sendMessage.mock.calls ).toEqual( Array( 3 ).fill( [ { type: 'checkCapture' } ] ) );
            delete chrome.runtime.id;
            delete globalThis.InfinityGauntletPageCapture;
            jest.useRealTimers();
        } );

        it( 'should put the page back when the extension was reloaded', async () => {
            jest.useFakeTimers();
            chrome.runtime.sendMessage.mockRejectedValue( new Error( 'Extension context invalidated.' ) );
            globalThis.InfinityGauntletPageCapture = { restore: jest.fn() };
            watchCaptureFromPage();
            await jest.advanceTimersByTimeAsync( 6000 );
            expect( globalThis.InfinityGauntletPageCapture.restore ).toHaveBeenCalledTimes( 1 );
            delete globalThis.InfinityGauntletPageCapture;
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

        it( 'should save an all-day schedule as Dark once, and leave a real schedule alone', async () => {
            chrome.storage.sync.get.mockResolvedValue( { darkModeScheduleEnabled: true, darkModeStartTime: '08:00', darkModeEndTime: '08:00' } );
            await convertDarkModeSchedule();
            expect( chrome.storage.sync.get ).toHaveBeenCalledWith( [ 'alwaysDarkMode', 'darkModeScheduleEnabled', 'darkModeStartTime', 'darkModeEndTime' ] );
            expect( chrome.storage.sync.set ).toHaveBeenCalledWith( { alwaysDarkMode: true, darkModeScheduleEnabled: false } );

            chrome.storage.sync.set.mockClear();
            chrome.storage.sync.get.mockResolvedValue( { alwaysDarkMode: true, darkModeScheduleEnabled: false, darkModeStartTime: '08:00', darkModeEndTime: '08:00' } );
            await convertDarkModeSchedule();
            chrome.storage.sync.get.mockResolvedValue( { darkModeScheduleEnabled: true, darkModeStartTime: '09:00', darkModeEndTime: '18:00' } );
            await convertDarkModeSchedule();
            expect( chrome.storage.sync.set ).not.toHaveBeenCalled();
        } );

        it( 'should log a failed conversion and carry on', async () => {
            chrome.storage.sync.get.mockRejectedValue( new Error( 'Storage unavailable' ) );
            await expect( convertDarkModeSchedule() ).resolves.toBeUndefined();
            expect( console.error ).toHaveBeenCalledWith( 'Service Worker: Error converting an all-day dark mode schedule:', expect.any( Error ) );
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
