const { sendMessageWithRetry } = window.URLBlockerUI;
const darkMode = window.InfinityGauntletDarkMode ||
    ( typeof require !== 'undefined' ? require( './dark-mode' ) : null );
const siteRules = window.InfinityGauntletSiteRules ||
    ( typeof require !== 'undefined' ? require( './utils/site-rules' ) : null );
const {
    DARK_MODE_STYLE_ID,
    DARK_MODE_ATTRIBUTE,
    DARK_MODE_CSS,
    applyInjectedDarkMode,
    getInjectedDarkModeState
} = darkMode;

const INTERNAL_URL_PREFIXES = [
    'chrome://',
    'chrome-extension://',
    'edge://',
    'brave://',
    'devtools://',
    'about:'
];
const BLOCK_SITE_TEXT = 'Block Site';
const BLOCK_PAGE_TEXT = 'Block Page';
const DEFAULT_SCREENSHOT_BUTTON_TEXT = 'Capture Full Page';
let fallbackDownloadId = null;
let currentTabUrl = '';

function showError( message ) {
    const errorDiv = document.getElementById( 'error-message' );
    if ( !errorDiv ) return;
    errorDiv.textContent = message;
    errorDiv.classList.add( 'visible' );
    setTimeout( () => errorDiv.classList.remove( 'visible' ), 3000 );
}

function clearError() {
    const errorDiv = document.getElementById( 'error-message' );
    if ( errorDiv ) errorDiv.classList.remove( 'visible' );
}

function isInternalUrl( url ) {
    return INTERNAL_URL_PREFIXES.some( prefix => url.startsWith( prefix ) );
}

function setBlockButtonState( blockButton, { disabled, text, color = '' } ) {
    if ( !blockButton ) return;
    blockButton.disabled = disabled;
    const label = document.getElementById( 'block-button-label' ) || blockButton;
    label.textContent = text;
    blockButton.style.backgroundColor = color;
}

function isPageOnly() {
    return document.getElementById( 'page-only-toggle' )?.checked === true;
}

function getDefaultButtonText() {
    return isPageOnly() ? BLOCK_PAGE_TEXT : BLOCK_SITE_TEXT;
}

function getBlockEntry( value ) {
    if ( isPageOnly() ) return siteRules.toPageEntry( value );
    return siteRules.hasScheme( value ) ? siteRules.toSiteEntry( value ) : value;
}

function updateBlockScope() {
    const urlInput = document.getElementById( 'url-input' );
    const blockButton = document.getElementById( 'block-button' );
    if ( !blockButton?.disabled ) {
        setBlockButtonState( blockButton, { disabled: false, text: getDefaultButtonText() } );
    }
    if ( !urlInput || !currentTabUrl ) return;

    const site = siteRules.toSiteEntry( currentTabUrl );
    const page = siteRules.toPageUrl( currentTabUrl );
    const isUnedited = [ site, page ].includes( urlInput.value.trim() );
    if ( isUnedited ) urlInput.value = isPageOnly() ? page : site;
}

function setScreenshotStatus( message ) {
    const status = document.getElementById( 'screenshot-status' );
    if ( status ) status.textContent = message || '';
}

function setScreenshotButtonState( screenshotButton, { disabled, text } ) {
    if ( !screenshotButton ) return;
    screenshotButton.disabled = disabled;
    screenshotButton.textContent = text;
}

function setFallbackDownload( nextFallbackDownloadId ) {
    fallbackDownloadId = nextFallbackDownloadId || null;
    const fallbackButton = document.getElementById( 'fallback-download-button' );
    if ( fallbackButton ) fallbackButton.classList.toggle( 'hidden', !fallbackDownloadId );
}

function isScriptableUrl( url ) {
    return typeof url === 'string' && !isInternalUrl( url );
}

function setDarkModeStatus( message ) {
    const status = document.getElementById( 'dark-mode-status' );
    if ( status ) status.textContent = message || '';
}

function updateDarkModeToggle( enabled, { disabled = false, loading = false } = {} ) {
    const button = document.getElementById( 'dark-mode-toggle' );
    if ( !button ) return;

    button.disabled = disabled || loading;
    button.classList.toggle( 'active', enabled );
    button.setAttribute( 'aria-pressed', String( enabled ) );

    const label = document.getElementById( 'dark-mode-label' );
    const text = loading ? 'Updating...' : enabled ? 'Restore Page' : 'Darken Page';
    if ( label ) {
        label.textContent = text;
    } else {
        button.textContent = text;
    }
}

async function getActiveTab() {
    const [ tab ] = await chrome.tabs.query( { active: true, currentWindow: true } );
    return tab;
}

async function getPageDarkModeState( tabId ) {
    const [ result ] = await chrome.scripting.executeScript( {
        target: { tabId },
        func: getInjectedDarkModeState,
        args: [ DARK_MODE_STYLE_ID, DARK_MODE_ATTRIBUTE ]
    } );
    return Boolean( result?.result );
}

async function setPageDarkMode( tabId, enabled ) {
    const [ result ] = await chrome.scripting.executeScript( {
        target: { tabId },
        func: applyInjectedDarkMode,
        args: [ DARK_MODE_STYLE_ID, DARK_MODE_CSS, DARK_MODE_ATTRIBUTE, enabled ]
    } );
    return Boolean( result?.result );
}

async function initializeDarkModeToggle() {
    const button = document.getElementById( 'dark-mode-toggle' );
    if ( !button ) return;

    try {
        const tab = await getActiveTab();
        if ( !tab?.id || !isScriptableUrl( tab.url ) ) {
            updateDarkModeToggle( false, { disabled: true } );
            setDarkModeStatus( 'Dark mode is not available on this page.' );
            return;
        }

        const enabled = await getPageDarkModeState( tab.id );
        updateDarkModeToggle( enabled );
        setDarkModeStatus( '' );
    } catch ( error ) {
        updateDarkModeToggle( false, { disabled: true } );
        setDarkModeStatus( 'Dark mode is not available on this page.' );
    }
}

async function toggleActivePageDarkMode() {
    const button = document.getElementById( 'dark-mode-toggle' );
    if ( !button ) return;

    const wasEnabled = button.getAttribute( 'aria-pressed' ) === 'true';
    updateDarkModeToggle( wasEnabled, { loading: true } );
    setDarkModeStatus( '' );

    try {
        const tab = await getActiveTab();
        if ( !tab?.id || !isScriptableUrl( tab.url ) ) {
            throw new Error( 'This page cannot be modified' );
        }

        const enabled = await setPageDarkMode( tab.id, !wasEnabled );
        updateDarkModeToggle( enabled );
        setDarkModeStatus( enabled ? 'Dark mode applied to this page.' : 'Original page appearance restored.' );
    } catch ( error ) {
        updateDarkModeToggle( wasEnabled );
        showError( 'Dark mode is not available on this page' );
    }
}

async function getCurrentUrl() {
    try {
        const tab = await getActiveTab();

        if ( !tab?.url ) {
            showError( 'Could not get current tab URL' );
            return;
        }

        if ( !isScriptableUrl( tab.url ) ) {
            showError( 'Cannot block browser pages' );
            return;
        }

        const urlInput = document.getElementById( 'url-input' );
        if ( !urlInput ) return;
        currentTabUrl = tab.url;
        urlInput.value = isPageOnly() ? siteRules.toPageUrl( tab.url ) : siteRules.toSiteEntry( tab.url );
        clearError();
    } catch ( error ) {
        console.error( 'Failed to get current tab:', error );
        showError( 'Failed to get current tab URL' );
    }
}

async function blockUrl() {
    const urlInput = document.getElementById( 'url-input' );
    const blockButton = document.getElementById( 'block-button' );

    if ( !urlInput ) return;

    const url = urlInput.value.trim();

    if ( !url ) {
        showError( 'Please enter a URL to block' );
        return;
    }

    const entry = getBlockEntry( url );
    if ( !entry ) {
        showError( 'Please enter a valid URL' );
        return;
    }

    setBlockButtonState( blockButton, { disabled: true, text: 'Blocking...' } );

    try {
        const response = await sendMessageWithRetry( {
            type: 'addUrl',
            url: entry
        } );

        if ( response?.success ) {
            setBlockButtonState( blockButton, {
                disabled: true,
                text: isPageOnly() ? '✓ Page Blocked!' : '✓ Site Blocked!',
                color: '#10b981'
            } );
            setTimeout( () => window.close(), 800 );
            return;
        }

        showError( response?.error || 'Failed to block site' );
        setBlockButtonState( blockButton, { disabled: false, text: getDefaultButtonText() } );
    } catch ( error ) {
        console.error( 'Failed to block URL:', error );
        showError( 'Failed to block site' );
        setBlockButtonState( blockButton, { disabled: false, text: getDefaultButtonText() } );
    }
}

async function captureFullPageScreenshot() {
    const screenshotButton = document.getElementById( 'screenshot-button' );
    setScreenshotButtonState( screenshotButton, {
        disabled: true,
        text: 'Capturing...'
    } );
    setScreenshotStatus( 'Capturing the page. Stay on this tab until the screenshot opens.' );
    setFallbackDownload( null );
    clearError();

    try {
        const response = await sendMessageWithRetry( {
            type: 'captureScreenshot', mode: 'full-page'
        } );

        if ( response?.success ) {
            setScreenshotStatus( 'Screenshot opened for review.' );
            setTimeout( () => setScreenshotStatus( '' ), 2500 );
            return response;
        }

        if ( response?.canDownloadCapturedPng && response.fallbackDownloadId ) {
            setFallbackDownload( response.fallbackDownloadId );
            setScreenshotStatus( 'Could not save to the library. You can download the captured PNG instead.' );
            showError( response?.error || 'Failed to save screenshot to the library' );
            return response;
        }

        showError( response?.error || 'Failed to capture screenshot' );
        setScreenshotStatus( '' );
        return response;
    } catch ( error ) {
        console.error( 'Failed to capture screenshot:', error );
        showError( 'Failed to capture screenshot' );
        setScreenshotStatus( '' );
        return { success: false, error: error.message };
    } finally {
        setScreenshotButtonState( screenshotButton, {
            disabled: false,
            text: DEFAULT_SCREENSHOT_BUTTON_TEXT
        } );
    }
}

async function downloadCapturedScreenshotFallback() {
    if ( !fallbackDownloadId ) return;

    try {
        const response = await sendMessageWithRetry( {
            type: 'downloadCapturedScreenshotFallback',
            fallbackDownloadId
        } );

        if ( response?.success ) {
            setFallbackDownload( null );
            setScreenshotStatus( 'Captured PNG downloaded.' );
            setTimeout( () => setScreenshotStatus( '' ), 2500 );
            return;
        }

        showError( response?.error || 'Failed to download captured PNG' );
    } catch ( error ) {
        console.error( 'Failed to download captured PNG:', error );
        showError( 'Failed to download captured PNG' );
    }
}

function openSettings() {
    chrome.tabs.create( { url: chrome.runtime.getURL( 'src/settings.html' ) } );
    window.close();
}

function openLibrary() {
    chrome.tabs.create( { url: chrome.runtime.getURL( 'src/screenshot-library.html' ) } );
    window.close();
}

function setupEventListeners() {
    const blockButton = document.getElementById( 'block-button' );
    if ( blockButton ) blockButton.addEventListener( 'click', blockUrl );

    const pageOnlyToggle = document.getElementById( 'page-only-toggle' );
    if ( pageOnlyToggle ) pageOnlyToggle.addEventListener( 'change', updateBlockScope );

    const screenshotButton = document.getElementById( 'screenshot-button' );
    if ( screenshotButton ) screenshotButton.addEventListener( 'click', captureFullPageScreenshot );

    const libraryButton = document.getElementById( 'library-button' );
    if ( libraryButton ) libraryButton.addEventListener( 'click', openLibrary );

    const fallbackButton = document.getElementById( 'fallback-download-button' );
    if ( fallbackButton ) fallbackButton.addEventListener( 'click', downloadCapturedScreenshotFallback );

    const darkModeToggle = document.getElementById( 'dark-mode-toggle' );
    if ( darkModeToggle ) darkModeToggle.addEventListener( 'click', toggleActivePageDarkMode );

    const settingsLink = document.getElementById( 'settings-link' );
    if ( settingsLink ) {
        settingsLink.addEventListener( 'click', ( e ) => {
            e.preventDefault();
            openSettings();
        } );
    }

    const urlInput = document.getElementById( 'url-input' );
    if ( urlInput ) {
        urlInput.addEventListener( 'keypress', ( e ) => {
            if ( e.key === 'Enter' ) blockUrl();
        } );
        urlInput.addEventListener( 'input', clearError );
    }
}

document.addEventListener( 'DOMContentLoaded', () => {
    setupEventListeners();
    getCurrentUrl();
    initializeDarkModeToggle();
} );

if ( typeof module !== 'undefined' && module.exports ) {
    module.exports = {
        blockUrl,
        updateBlockScope,
        captureFullPageScreenshot,
        downloadCapturedScreenshotFallback,
        getCurrentUrl,
        getActiveTab,
        getPageDarkModeState,
        setPageDarkMode,
        initializeDarkModeToggle,
        toggleActivePageDarkMode,
        applyInjectedDarkMode,
        getInjectedDarkModeState,
        updateDarkModeToggle,
        isScriptableUrl,
        openSettings,
        openLibrary,
        showError,
        clearError,
        DARK_MODE_STYLE_ID,
        DARK_MODE_ATTRIBUTE
    };
}
