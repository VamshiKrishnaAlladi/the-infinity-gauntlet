const {
    showError,
    clearError,
    blockUrl,
    updateBlockScope,
    captureFullPageScreenshot,
    getCurrentUrl,
    initializeDarkModeToggle,
    toggleActivePageDarkMode,
    applyInjectedDarkMode,
    getInjectedDarkModeState,
    DARK_MODE_STYLE_ID,
    DARK_MODE_ATTRIBUTE,
    openSettings
} = require( '../../src/popup' );

describe( 'Popup UI Module', () => {
    let urlInput;
    let blockButton;
    let pageOnlyToggle;
    let screenshotButton;
    let screenshotStatus;
    let errorMessage;
    let settingsLink;
    let darkModeToggle;
    let darkModeLabel;
    let darkModeStatus;

    function setupDOM() {
        urlInput = document.createElement( 'input' );
        urlInput.id = 'url-input';
        urlInput.type = 'text';

        blockButton = document.createElement( 'button' );
        blockButton.id = 'block-button';
        blockButton.textContent = 'Block Site';

        pageOnlyToggle = document.createElement( 'input' );
        pageOnlyToggle.id = 'page-only-toggle';
        pageOnlyToggle.type = 'checkbox';

        screenshotButton = document.createElement( 'button' );
        screenshotButton.id = 'screenshot-button';
        screenshotButton.textContent = 'Capture Full Page';

        screenshotStatus = document.createElement( 'p' );
        screenshotStatus.id = 'screenshot-status';

        errorMessage = document.createElement( 'div' );
        errorMessage.id = 'error-message';
        errorMessage.className = 'error-message';

        settingsLink = document.createElement( 'a' );
        settingsLink.id = 'settings-link';
        settingsLink.href = '#';

        darkModeToggle = document.createElement( 'button' );
        darkModeToggle.id = 'dark-mode-toggle';
        darkModeToggle.setAttribute( 'aria-pressed', 'false' );

        darkModeLabel = document.createElement( 'span' );
        darkModeLabel.id = 'dark-mode-label';
        darkModeLabel.textContent = 'Darken Page';
        darkModeToggle.appendChild( darkModeLabel );

        darkModeStatus = document.createElement( 'p' );
        darkModeStatus.id = 'dark-mode-status';

        document.body.appendChild( urlInput );
        document.body.appendChild( pageOnlyToggle );
        document.body.appendChild( blockButton );
        document.body.appendChild( screenshotButton );
        document.body.appendChild( screenshotStatus );
        document.body.appendChild( errorMessage );
        document.body.appendChild( settingsLink );
        document.body.appendChild( darkModeToggle );
        document.body.appendChild( darkModeStatus );
    }

    function cleanupDOM() {
        document.body.innerHTML = '';
    }

    beforeEach( () => {
        setupDOM();
        jest.clearAllMocks();
    } );

    afterEach( () => {
        cleanupDOM();
    } );

    describe( 'Error Message Display', () => {
        it( 'should display error message text', () => {
            showError( 'Please enter a URL to block' );

            expect( errorMessage.textContent ).toBe( 'Please enter a URL to block' );
        } );

        it( 'should add visible class to error message', () => {
            showError( 'Test error' );

            expect( errorMessage.classList.contains( 'visible' ) ).toBe( true );
        } );

        it( 'should clear error message', () => {
            showError( 'Some error' );
            clearError();

            expect( errorMessage.classList.contains( 'visible' ) ).toBe( false );
        } );
    } );

    describe( 'Block URL Functionality', () => {
        it( 'should show error for empty URL input', async () => {
            urlInput.value = '';

            await blockUrl();

            expect( errorMessage.textContent ).toBe( 'Please enter a URL to block' );
            expect( errorMessage.classList.contains( 'visible' ) ).toBe( true );
        } );

        it( 'should show error for whitespace-only URL input', async () => {
            urlInput.value = '   ';

            await blockUrl();

            expect( errorMessage.textContent ).toBe( 'Please enter a URL to block' );
            expect( errorMessage.classList.contains( 'visible' ) ).toBe( true );
        } );

        it( 'should send message to service worker with URL', async () => {
            urlInput.value = 'youtube.com';

            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true
            } );

            await blockUrl();

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                type: 'addUrl',
                url: 'youtube.com'
            } );
        } );

        it( 'should block the whole site when a full address is entered', async () => {
            urlInput.value = 'https://www.youtube.com/watch?v=123';
            chrome.runtime.sendMessage.mockResolvedValue( { success: true } );

            await blockUrl();

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( { type: 'addUrl', url: 'youtube.com' } );
        } );

        it( 'should keep a section typed without a scheme', async () => {
            urlInput.value = 'youtube.com/shorts';
            chrome.runtime.sendMessage.mockResolvedValue( { success: true } );

            await blockUrl();

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( { type: 'addUrl', url: 'youtube.com/shorts' } );
        } );

        it( 'should block only the current page when that option is on', async () => {
            chrome.tabs.query.mockResolvedValue( [ { url: 'https://www.youtube.com/watch?v=123#comments' } ] );
            chrome.runtime.sendMessage.mockResolvedValue( { success: true } );
            await getCurrentUrl();

            pageOnlyToggle.checked = true;
            updateBlockScope();
            expect( urlInput.value ).toBe( 'https://www.youtube.com/watch?v=123' );
            expect( blockButton.textContent ).toBe( 'Block Page' );

            await blockUrl();
            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                type: 'addUrl',
                url: 'page:https://www.youtube.com/watch?v=123'
            } );
            expect( blockButton.textContent ).toBe( '✓ Page Blocked!' );
        } );

        it( 'should return to the whole site when the page option is turned off', async () => {
            chrome.tabs.query.mockResolvedValue( [ { url: 'https://www.youtube.com/watch?v=123' } ] );
            await getCurrentUrl();

            pageOnlyToggle.checked = true;
            updateBlockScope();
            pageOnlyToggle.checked = false;
            updateBlockScope();

            expect( urlInput.value ).toBe( 'youtube.com' );
            expect( blockButton.textContent ).toBe( 'Block Site' );
        } );

        it( 'should not overwrite an edited address when the page option changes', async () => {
            chrome.tabs.query.mockResolvedValue( [ { url: 'https://www.youtube.com/watch?v=123' } ] );
            await getCurrentUrl();

            urlInput.value = 'example.com/news';
            pageOnlyToggle.checked = true;
            updateBlockScope();

            expect( urlInput.value ).toBe( 'example.com/news' );
        } );

        it( 'should reject a page address that cannot be parsed', async () => {
            urlInput.value = 'not a url';
            pageOnlyToggle.checked = true;

            await blockUrl();

            expect( errorMessage.textContent ).toBe( 'Please enter a valid URL' );
            expect( chrome.runtime.sendMessage ).not.toHaveBeenCalled();
        } );

        it( 'should handle successful URL blocking', async () => {
            urlInput.value = 'youtube.com';
            blockButton.textContent = 'Block Site';

            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true
            } );

            // Mock window.close
            global.window.close = jest.fn();

            await blockUrl();

            expect( blockButton.textContent ).toBe( '✓ Site Blocked!' );
        } );

        it( 'should handle blocking failure', async () => {
            urlInput.value = 'youtube.com';

            chrome.runtime.sendMessage.mockResolvedValue( {
                success: false,
                error: 'Storage error'
            } );

            await blockUrl();

            expect( errorMessage.textContent ).toBe( 'Storage error' );
            expect( errorMessage.classList.contains( 'visible' ) ).toBe( true );
        } );
    } );

    describe( 'Get Current URL Functionality', () => {
        it( 'should populate input with the site of the current tab', async () => {
            chrome.tabs.query.mockResolvedValue( [
                { url: 'https://youtube.com/watch?v=123' }
            ] );

            await getCurrentUrl();

            expect( urlInput.value ).toBe( 'youtube.com' );
        } );

        it( 'should show error for chrome:// URLs', async () => {
            chrome.tabs.query.mockResolvedValue( [
                { url: 'chrome://extensions' }
            ] );

            await getCurrentUrl();

            expect( errorMessage.textContent ).toBe( 'Cannot block browser pages' );
        } );

        it( 'should show error for extension URLs', async () => {
            chrome.tabs.query.mockResolvedValue( [
                { url: 'chrome-extension://abc123/popup.html' }
            ] );

            await getCurrentUrl();

            expect( errorMessage.textContent ).toBe( 'Cannot block browser pages' );
        } );

        it( 'should show error when no tab URL available', async () => {
            chrome.tabs.query.mockResolvedValue( [ {} ] );

            await getCurrentUrl();

            expect( errorMessage.textContent ).toBe( 'Could not get current tab URL' );
        } );
    } );

    describe( 'Full Page Screenshot Functionality', () => {
        it( 'should send screenshot message to service worker', async () => {
            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true
            } );

            await captureFullPageScreenshot();

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                type: 'captureScreenshot', mode: 'full-page'
            } );
        } );

        it( 'should show status when screenshot succeeds', async () => {
            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true
            } );

            await captureFullPageScreenshot();

            expect( screenshotStatus.textContent ).toBe( 'Screenshot opened for review.' );
            expect( screenshotButton.disabled ).toBe( false );
        } );

        it( 'should show service worker error when screenshot fails', async () => {
            chrome.runtime.sendMessage.mockResolvedValue( {
                success: false,
                error: 'Cannot capture browser pages'
            } );

            await captureFullPageScreenshot();

            expect( errorMessage.textContent ).toBe( 'Cannot capture browser pages' );
            expect( errorMessage.classList.contains( 'visible' ) ).toBe( true );
            expect( screenshotButton.disabled ).toBe( false );
        } );
    } );

    describe( 'Page Dark Mode', () => {
        it( 'should add and remove only the extension-owned dark mode style', () => {
            expect( applyInjectedDarkMode(
                DARK_MODE_STYLE_ID,
                'html { filter: invert(1); }',
                DARK_MODE_ATTRIBUTE,
                true
            ) ).toBe( true );
            expect( getInjectedDarkModeState( DARK_MODE_STYLE_ID, DARK_MODE_ATTRIBUTE ) ).toBe( true );
            expect( document.getElementById( DARK_MODE_STYLE_ID ).textContent ).toContain( 'invert(1)' );

            expect( applyInjectedDarkMode(
                DARK_MODE_STYLE_ID,
                '',
                DARK_MODE_ATTRIBUTE,
                false
            ) ).toBe( false );
            expect( getInjectedDarkModeState( DARK_MODE_STYLE_ID, DARK_MODE_ATTRIBUTE ) ).toBe( false );
            expect( document.getElementById( DARK_MODE_STYLE_ID ) ).toBeNull();
        } );

        it( 'should detect the active page dark mode state', async () => {
            chrome.tabs.query.mockResolvedValue( [
                { id: 17, url: 'https://example.com' }
            ] );
            chrome.scripting.executeScript.mockResolvedValue( [ { result: true } ] );

            await initializeDarkModeToggle();

            expect( darkModeToggle.getAttribute( 'aria-pressed' ) ).toBe( 'true' );
            expect( darkModeLabel.textContent ).toBe( 'Restore Page' );
            expect( darkModeToggle.classList.contains( 'active' ) ).toBe( true );
        } );

        it( 'should darken and then restore the active page', async () => {
            chrome.tabs.query.mockResolvedValue( [
                { id: 23, url: 'https://example.com' }
            ] );
            chrome.scripting.executeScript
                .mockResolvedValueOnce( [ { result: true } ] )
                .mockResolvedValueOnce( [ { result: false } ] );

            await toggleActivePageDarkMode();

            expect( chrome.scripting.executeScript ).toHaveBeenLastCalledWith( expect.objectContaining( {
                target: { tabId: 23 },
                args: expect.arrayContaining( [ true ] )
            } ) );
            expect( darkModeLabel.textContent ).toBe( 'Restore Page' );
            expect( darkModeStatus.textContent ).toBe( 'Dark mode applied to this page.' );

            await toggleActivePageDarkMode();

            expect( chrome.scripting.executeScript ).toHaveBeenLastCalledWith( expect.objectContaining( {
                target: { tabId: 23 },
                args: expect.arrayContaining( [ false ] )
            } ) );
            expect( darkModeLabel.textContent ).toBe( 'Darken Page' );
            expect( darkModeStatus.textContent ).toBe( 'Original page appearance restored.' );
        } );

        it( 'should disable dark mode on restricted browser pages', async () => {
            chrome.tabs.query.mockResolvedValue( [
                { id: 31, url: 'chrome://extensions' }
            ] );

            await initializeDarkModeToggle();

            expect( darkModeToggle.disabled ).toBe( true );
            expect( chrome.scripting.executeScript ).not.toHaveBeenCalled();
            expect( darkModeStatus.textContent ).toBe( 'Dark mode is not available on this page.' );
        } );
    } );

} );
