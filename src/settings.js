const { formatDuration, sendMessageWithRetry } = window.URLBlockerUI;
const darkMode = window.InfinityGauntletDarkMode ||
    ( typeof require !== 'undefined' ? require( './dark-mode' ) : null );
const siteRules = window.InfinityGauntletSiteRules ||
    ( typeof require !== 'undefined' ? require( './utils/site-rules' ) : null );
const {
    ALWAYS_DARK_MODE_KEY,
    DARK_MODE_SCHEDULE_KEY,
    DARK_MODE_START_TIME_KEY,
    DARK_MODE_END_TIME_KEY,
    DEFAULT_DARK_MODE_START_TIME,
    DEFAULT_DARK_MODE_END_TIME
} = darkMode;

const youtube = window.InfinityGauntletYouTube ||
    ( typeof require !== 'undefined' ? require( './youtube-settings' ) : null );
const YOUTUBE_FEATURES = [
    { toggleId: 'youtube-hide-shorts', key: youtube.HIDE_SHORTS_KEY, name: 'Hide Shorts' },
    { toggleId: 'youtube-mini-player', key: youtube.MINI_PLAYER_KEY, name: 'Mini player' }
];

const DEFAULT_BYPASS_DURATION = 600;
let blockedUrls = [];

function updateDurationHint( seconds ) {
    const hintElement = document.getElementById( 'duration-hint' );
    if ( hintElement ) hintElement.textContent = formatDuration( seconds );
}

function getDarkModeSettingElements() {
    return {
        alwaysToggle: document.getElementById( 'always-dark-mode' ),
        scheduleToggle: document.getElementById( 'dark-mode-schedule' ),
        startTimeInput: document.getElementById( 'dark-mode-start-time' ),
        endTimeInput: document.getElementById( 'dark-mode-end-time' ),
        timeControls: document.getElementById( 'schedule-time-controls' )
    };
}

function updateScheduleControls() {
    const { scheduleToggle, startTimeInput, endTimeInput, timeControls } = getDarkModeSettingElements();
    const enabled = scheduleToggle?.checked === true;

    if ( startTimeInput ) startTimeInput.disabled = !enabled;
    if ( endTimeInput ) endTimeInput.disabled = !enabled;
    if ( timeControls ) {
        timeControls.classList.toggle( 'disabled', !enabled );
        timeControls.setAttribute( 'aria-disabled', String( !enabled ) );
    }
}

function showStatus( message, type ) {
    const statusElement = document.getElementById( 'status-message' );
    if ( !statusElement ) return;
    statusElement.textContent = message;
    statusElement.className = `status-message ${type}`;
    setTimeout( () => {
        statusElement.className = 'status-message';
    }, 3000 );
}

function showError( message ) {
    const errorElement = document.getElementById( 'error-message' );
    if ( !errorElement ) return;
    errorElement.textContent = message;
    errorElement.classList.add( 'visible' );
    setTimeout( () => errorElement.classList.remove( 'visible' ), 3000 );
}

function renderUrlList( urls ) {
    const urlList = document.getElementById( 'url-list' );
    const emptyState = document.getElementById( 'empty-state' );

    if ( !urlList ) return;
    urlList.innerHTML = '';
    if ( emptyState ) emptyState.classList.toggle( 'visible', urls.length === 0 );
    if ( urls.length === 0 ) return;

    for ( const url of urls ) {
        const li = document.createElement( 'li' );
        li.className = 'url-item';

        const urlText = document.createElement( 'span' );
        urlText.className = 'url-text';
        urlText.textContent = siteRules.getEntryLabel( url );

        const removeButton = document.createElement( 'button' );
        removeButton.className = 'remove-button';
        removeButton.textContent = 'Remove';
        removeButton.addEventListener( 'click', () => removeUrl( url ) );

        li.appendChild( urlText );
        li.appendChild( removeButton );
        urlList.appendChild( li );
    }
}

async function loadBlockedUrls() {
    try {
        const response = await sendMessageWithRetry( { type: 'getBlockedUrls' } );
        blockedUrls = response?.success ? response.urls || [] : [];
        renderUrlList( blockedUrls );
    } catch ( error ) {
        console.error( 'Failed to load blocked URLs:', error );
        showError( 'Failed to load blocked URLs' );
    }
}

async function addUrl() {
    const input = document.getElementById( 'url-input' );
    if ( !input ) return;

    const url = input.value.trim();

    if ( !url ) {
        showError( 'Please enter a valid URL' );
        return;
    }

    try {
        const response = await sendMessageWithRetry( {
            type: 'addUrl',
            url
        } );

        if ( response?.success ) {
            blockedUrls = response.urls || [ ...blockedUrls, url ];
            renderUrlList( blockedUrls );
            input.value = '';
            return;
        }
        showError( response?.error || 'Failed to add URL' );
    } catch ( error ) {
        console.error( 'Failed to add URL:', error );
        showError( 'Failed to add URL' );
    }
}

async function removeUrl( url ) {
    try {
        const response = await sendMessageWithRetry( {
            type: 'removeUrl',
            url
        } );

        if ( response?.success ) {
            blockedUrls = response.urls || blockedUrls.filter( u => u !== url );
            renderUrlList( blockedUrls );
            return;
        }
        showError( response?.error || 'Failed to remove URL' );
    } catch ( error ) {
        console.error( 'Failed to remove URL:', error );
        showError( 'Failed to remove URL' );
    }
}

async function loadSettings() {
    try {
        const result = await chrome.storage.sync.get( [
            'bypassDuration',
            ALWAYS_DARK_MODE_KEY,
            DARK_MODE_SCHEDULE_KEY,
            DARK_MODE_START_TIME_KEY,
            DARK_MODE_END_TIME_KEY,
            ...YOUTUBE_FEATURES.map( feature => feature.key )
        ] );
        const duration = result.bypassDuration || DEFAULT_BYPASS_DURATION;

        const input = document.getElementById( 'bypass-duration' );
        if ( input ) {
            input.value = duration;
        }

        const {
            alwaysToggle: alwaysDarkModeToggle,
            scheduleToggle,
            startTimeInput,
            endTimeInput
        } = getDarkModeSettingElements();
        if ( alwaysDarkModeToggle ) {
            alwaysDarkModeToggle.checked = result[ ALWAYS_DARK_MODE_KEY ] === true;
        }
        if ( scheduleToggle ) {
            scheduleToggle.checked = result[ DARK_MODE_SCHEDULE_KEY ] === true &&
                result[ ALWAYS_DARK_MODE_KEY ] !== true;
        }
        if ( startTimeInput ) {
            startTimeInput.value = darkMode.normalizeTime(
                result[ DARK_MODE_START_TIME_KEY ],
                DEFAULT_DARK_MODE_START_TIME
            );
        }
        if ( endTimeInput ) {
            endTimeInput.value = darkMode.normalizeTime(
                result[ DARK_MODE_END_TIME_KEY ],
                DEFAULT_DARK_MODE_END_TIME
            );
        }
        updateScheduleControls();
        for ( const { toggleId, key } of YOUTUBE_FEATURES ) {
            const toggle = document.getElementById( toggleId );
            if ( toggle ) toggle.checked = youtube.isFeatureEnabled( result, key );
        }
        updateDurationHint( duration );
    } catch ( error ) {
        console.error( 'Failed to load settings:', error );
    }
}

async function saveSettings() {
    const input = document.getElementById( 'bypass-duration' );
    if ( !input ) return;
    const {
        alwaysToggle: alwaysDarkModeToggle,
        scheduleToggle,
        startTimeInput,
        endTimeInput
    } = getDarkModeSettingElements();
    const alwaysEnabled = alwaysDarkModeToggle?.checked === true;
    const scheduleEnabled = !alwaysEnabled && scheduleToggle?.checked === true;
    if ( scheduleToggle ) scheduleToggle.checked = scheduleEnabled;
    updateScheduleControls();

    const parsed = parseInt( input.value, 10 );
    const duration = Math.max( 10, Math.min( 3600, Number.isNaN( parsed ) ? 10 : parsed ) );
    input.value = String( duration );

    try {
        await chrome.storage.sync.set( {
            bypassDuration: duration,
            [ ALWAYS_DARK_MODE_KEY ]: alwaysEnabled,
            [ DARK_MODE_SCHEDULE_KEY ]: scheduleEnabled,
            [ DARK_MODE_START_TIME_KEY ]: darkMode.normalizeTime(
                startTimeInput?.value,
                DEFAULT_DARK_MODE_START_TIME
            ),
            [ DARK_MODE_END_TIME_KEY ]: darkMode.normalizeTime(
                endTimeInput?.value,
                DEFAULT_DARK_MODE_END_TIME
            )
        } );
        showStatus( 'Settings saved!', 'success' );
        updateDurationHint( duration );
    } catch ( error ) {
        console.error( 'Failed to save settings:', error );
        showStatus( 'Failed to save settings', 'error' );
    }
}

async function saveAlwaysDarkMode() {
    const {
        alwaysToggle: toggle,
        scheduleToggle,
        startTimeInput,
        endTimeInput
    } = getDarkModeSettingElements();
    if ( !toggle ) return;
    const previousScheduleState = scheduleToggle?.checked === true;

    if ( toggle.checked && scheduleToggle ) scheduleToggle.checked = false;
    updateScheduleControls();

    try {
        await chrome.storage.sync.set( {
            [ ALWAYS_DARK_MODE_KEY ]: toggle.checked,
            [ DARK_MODE_SCHEDULE_KEY ]: scheduleToggle?.checked === true,
            [ DARK_MODE_START_TIME_KEY ]: darkMode.normalizeTime(
                startTimeInput?.value,
                DEFAULT_DARK_MODE_START_TIME
            ),
            [ DARK_MODE_END_TIME_KEY ]: darkMode.normalizeTime(
                endTimeInput?.value,
                DEFAULT_DARK_MODE_END_TIME
            )
        } );
        showStatus(
            toggle.checked ? 'Automatic dark mode enabled.' : 'Automatic dark mode disabled.',
            'success'
        );
    } catch ( error ) {
        console.error( 'Failed to save dark mode setting:', error );
        toggle.checked = !toggle.checked;
        if ( scheduleToggle ) scheduleToggle.checked = previousScheduleState;
        updateScheduleControls();
        showStatus( 'Failed to save dark mode setting', 'error' );
    }
}

async function saveDarkModeSchedule() {
    const {
        alwaysToggle,
        scheduleToggle,
        startTimeInput,
        endTimeInput
    } = getDarkModeSettingElements();
    if ( !scheduleToggle ) return;

    const previousAlwaysState = alwaysToggle?.checked === true;
    if ( scheduleToggle.checked && alwaysToggle ) alwaysToggle.checked = false;
    updateScheduleControls();

    try {
        await chrome.storage.sync.set( {
            [ ALWAYS_DARK_MODE_KEY ]: alwaysToggle?.checked === true,
            [ DARK_MODE_SCHEDULE_KEY ]: scheduleToggle.checked,
            [ DARK_MODE_START_TIME_KEY ]: darkMode.normalizeTime(
                startTimeInput?.value,
                DEFAULT_DARK_MODE_START_TIME
            ),
            [ DARK_MODE_END_TIME_KEY ]: darkMode.normalizeTime(
                endTimeInput?.value,
                DEFAULT_DARK_MODE_END_TIME
            )
        } );
        showStatus(
            scheduleToggle.checked ? 'Night dark mode schedule enabled.' : 'Dark mode schedule disabled.',
            'success'
        );
    } catch ( error ) {
        console.error( 'Failed to save dark mode schedule:', error );
        scheduleToggle.checked = !scheduleToggle.checked;
        if ( alwaysToggle ) alwaysToggle.checked = previousAlwaysState;
        updateScheduleControls();
        showStatus( 'Failed to save dark mode schedule', 'error' );
    }
}

async function saveYouTubeFeature( { toggleId, key, name } ) {
    const toggle = document.getElementById( toggleId );
    if ( !toggle ) return;
    const enabled = toggle.checked;

    try {
        await chrome.storage.sync.set( { [ key ]: enabled } );
        showStatus( `${name} turned ${enabled ? 'on' : 'off'}.`, 'success' );
    } catch ( error ) {
        console.error( 'Failed to save YouTube setting:', error );
        toggle.checked = !enabled;
        showStatus( 'Failed to save YouTube setting', 'error' );
    }
}

function openLibrary() {
    chrome.tabs.create( { url: chrome.runtime.getURL( 'src/screenshot-library.html' ) } );
}

function setupEventListeners() {
    const saveButton = document.getElementById( 'save-button' );
    const addUrlButton = document.getElementById( 'add-url-button' );
    const durationInput = document.getElementById( 'bypass-duration' );
    const urlInput = document.getElementById( 'url-input' );
    const openLibraryButton = document.getElementById( 'open-library-button' );
    const {
        alwaysToggle: alwaysDarkModeToggle,
        scheduleToggle,
        startTimeInput,
        endTimeInput
    } = getDarkModeSettingElements();

    if ( saveButton ) saveButton.addEventListener( 'click', saveSettings );
    if ( openLibraryButton ) openLibraryButton.addEventListener( 'click', openLibrary );
    if ( alwaysDarkModeToggle ) alwaysDarkModeToggle.addEventListener( 'change', saveAlwaysDarkMode );
    if ( scheduleToggle ) scheduleToggle.addEventListener( 'change', saveDarkModeSchedule );
    if ( startTimeInput ) startTimeInput.addEventListener( 'change', saveDarkModeSchedule );
    if ( endTimeInput ) endTimeInput.addEventListener( 'change', saveDarkModeSchedule );
    for ( const feature of YOUTUBE_FEATURES ) {
        document.getElementById( feature.toggleId )
            ?.addEventListener( 'change', () => saveYouTubeFeature( feature ) );
    }

    if ( addUrlButton ) addUrlButton.addEventListener( 'click', addUrl );

    if ( durationInput ) {
        durationInput.addEventListener( 'input', () => {
            const value = parseInt( durationInput.value, 10 );
            if ( !Number.isNaN( value ) && value > 0 ) updateDurationHint( value );
        } );
    }

    if ( urlInput ) {
        urlInput.addEventListener( 'keypress', ( e ) => {
            if ( e.key === 'Enter' ) addUrl();
        } );
    }
}

document.addEventListener( 'DOMContentLoaded', () => {
    loadSettings();
    loadBlockedUrls();
    setupEventListeners();
} );

if ( typeof module !== 'undefined' && module.exports ) {
    module.exports = {
        updateDurationHint,
        showStatus,
        showError,
        loadSettings,
        saveSettings,
        saveAlwaysDarkMode,
        saveDarkModeSchedule,
        saveYouTubeFeature,
        updateScheduleControls,
        loadBlockedUrls,
        addUrl,
        removeUrl,
        renderUrlList,
        openLibrary,
        YOUTUBE_FEATURES,
        DEFAULT_BYPASS_DURATION,
        ALWAYS_DARK_MODE_KEY,
        DARK_MODE_SCHEDULE_KEY,
        DARK_MODE_START_TIME_KEY,
        DARK_MODE_END_TIME_KEY
    };
}
