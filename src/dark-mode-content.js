const darkMode = globalThis.InfinityGauntletDarkMode;
const toolState = globalThis.InfinityGauntletToolState;
const TOOL_ID = 'appearance';
let appearanceRequestId = 0;
let scheduleRefreshTimer = null;

const sitePreferenceKey = darkMode.getSitePreferenceKey( window.location.href );
const DARK_MODE_KEYS = [ ...darkMode.AUTOMATIC_DARK_MODE_KEYS, sitePreferenceKey, toolState.getToolKey( TOOL_ID ) ];

async function waitForPageAppearance() {
    if ( document.readyState === 'loading' ) {
        await new Promise( resolve => {
            document.addEventListener( 'DOMContentLoaded', resolve, { once: true } );
        } );
    }

    await new Promise( resolve => {
        if ( typeof requestAnimationFrame === 'function' ) {
            requestAnimationFrame( () => requestAnimationFrame( resolve ) );
            return;
        }
        setTimeout( resolve, 0 );
    } );
}

async function applyDarkModeWhenReady( enabled ) {
    const requestId = ++appearanceRequestId;
    if ( !enabled ) return darkMode.applyDarkMode( false );

    await waitForPageAppearance();
    if ( requestId !== appearanceRequestId ) return darkMode.getDarkModeState();

    if ( darkMode.isPageAlreadyDark() ) {
        darkMode.applyDarkMode( false );
        return false;
    }

    return darkMode.applyDarkMode( true );
}

async function getAutomaticDarkModeSettings() {
    return chrome.storage.sync.get( DARK_MODE_KEYS );
}

async function applyStoredDarkMode( date = new Date(), overrides = {} ) {
    const storedSettings = await getAutomaticDarkModeSettings();
    const settings = { ...storedSettings, ...overrides };
    const enabled = toolState.isToolEnabled( settings, TOOL_ID ) &&
        darkMode.shouldUseDarkMode( settings, settings[ sitePreferenceKey ], date );
    const applied = await applyDarkModeWhenReady( enabled );
    return { applied, settings };
}

function clearScheduleRefresh() {
    if ( scheduleRefreshTimer ) {
        clearTimeout( scheduleRefreshTimer );
        scheduleRefreshTimer = null;
    }
}

function scheduleNextDarkModeRefresh( settings, date = new Date() ) {
    clearScheduleRefresh();
    const delay = darkMode.getNextScheduleBoundaryDelay( settings, date );
    if ( delay === null ) return;

    scheduleRefreshTimer = setTimeout( () => {
        refreshAutomaticDarkMode();
    }, delay + 250 );
}

async function refreshAutomaticDarkMode( overrides = {}, date = new Date() ) {
    const result = await applyStoredDarkMode( date, overrides );
    scheduleNextDarkModeRefresh( result.settings, date );
    return result.applied;
}

function handleDarkModeSettingChange( changes, areaName ) {
    if ( areaName !== 'sync' ) return;

    const overrides = {};
    for ( const key of DARK_MODE_KEYS ) {
        if ( changes[ key ] ) overrides[ key ] = changes[ key ].newValue;
    }
    if ( Object.keys( overrides ).length === 0 ) return;

    return refreshAutomaticDarkMode( overrides );
}

async function initializeAutomaticDarkMode() {
    await refreshAutomaticDarkMode();
    chrome.storage.onChanged.addListener( handleDarkModeSettingChange );
}

if ( typeof module === 'undefined' ) {
    initializeAutomaticDarkMode();
}

if ( typeof module !== 'undefined' && module.exports ) {
    module.exports = {
        waitForPageAppearance,
        applyDarkModeWhenReady,
        getAutomaticDarkModeSettings,
        applyStoredDarkMode,
        clearScheduleRefresh,
        scheduleNextDarkModeRefresh,
        refreshAutomaticDarkMode,
        handleDarkModeSettingChange,
        initializeAutomaticDarkMode
    };
}
