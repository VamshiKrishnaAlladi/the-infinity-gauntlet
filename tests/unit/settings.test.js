const {
    showError,
    showStatus,
    renderUrlList,
    loadBlockedUrls,
    addUrl,
    removeUrl,
    updateDurationHint,
    loadSettings,
    saveSettings,
    saveAlwaysDarkMode,
    saveDarkModeSchedule,
    saveYouTubeFeature,
    YOUTUBE_FEATURES,
    DEFAULT_BYPASS_DURATION
} = require( '../../src/settings' );
const { formatDuration } = require( '../../src/utils/ui-helpers' );
const { readFileSync } = require( 'node:fs' );
const { join } = require( 'node:path' );
const settingsHtml = readFileSync( join( __dirname, '../../src/settings.html' ), 'utf8' );

describe( 'Settings UI Module', () => {
    let urlInput;
    let addUrlButton;
    let errorMessage;
    let statusMessage;
    let urlList;
    let emptyState;
    let bypassDurationInput;
    let durationHint;
    let alwaysDarkModeToggle;
    let darkModeScheduleToggle;
    let darkModeStartTime;
    let darkModeEndTime;
    let scheduleTimeControls;

    function setupDOM() {
        urlInput = document.createElement( 'input' );
        urlInput.id = 'url-input';

        addUrlButton = document.createElement( 'button' );
        addUrlButton.id = 'add-url-button';

        errorMessage = document.createElement( 'div' );
        errorMessage.id = 'error-message';
        errorMessage.className = 'error-message';

        statusMessage = document.createElement( 'div' );
        statusMessage.id = 'status-message';
        statusMessage.className = 'status-message';

        urlList = document.createElement( 'ul' );
        urlList.id = 'url-list';
        urlList.className = 'url-list';

        emptyState = document.createElement( 'div' );
        emptyState.id = 'empty-state';
        emptyState.className = 'empty-state';

        bypassDurationInput = document.createElement( 'input' );
        bypassDurationInput.id = 'bypass-duration';
        bypassDurationInput.type = 'number';
        bypassDurationInput.value = '600';

        durationHint = document.createElement( 'p' );
        durationHint.id = 'duration-hint';

        alwaysDarkModeToggle = document.createElement( 'input' );
        alwaysDarkModeToggle.id = 'always-dark-mode';
        alwaysDarkModeToggle.type = 'checkbox';

        darkModeScheduleToggle = document.createElement( 'input' );
        darkModeScheduleToggle.id = 'dark-mode-schedule';
        darkModeScheduleToggle.type = 'checkbox';

        darkModeStartTime = document.createElement( 'input' );
        darkModeStartTime.id = 'dark-mode-start-time';
        darkModeStartTime.type = 'time';
        darkModeStartTime.value = '19:00';

        darkModeEndTime = document.createElement( 'input' );
        darkModeEndTime.id = 'dark-mode-end-time';
        darkModeEndTime.type = 'time';
        darkModeEndTime.value = '07:00';

        scheduleTimeControls = document.createElement( 'div' );
        scheduleTimeControls.id = 'schedule-time-controls';

        document.body.appendChild( urlInput );
        document.body.appendChild( addUrlButton );
        document.body.appendChild( errorMessage );
        document.body.appendChild( statusMessage );
        document.body.appendChild( urlList );
        document.body.appendChild( emptyState );
        document.body.appendChild( bypassDurationInput );
        document.body.appendChild( durationHint );
        document.body.appendChild( alwaysDarkModeToggle );
        document.body.appendChild( darkModeScheduleToggle );
        document.body.appendChild( darkModeStartTime );
        document.body.appendChild( darkModeEndTime );
        document.body.appendChild( scheduleTimeControls );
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

    describe( 'URL List Rendering', () => {
        it( 'should render all URLs in the list', () => {
            const urls = [ 'youtube.com', 'twitter.com', 'facebook.com' ];

            renderUrlList( urls );

            const listItems = urlList.querySelectorAll( 'li' );
            expect( listItems.length ).toBe( 3 );
        } );

        it( 'should render each URL with a remove button', () => {
            const urls = [ 'youtube.com', 'twitter.com' ];

            renderUrlList( urls );

            const removeButtons = urlList.querySelectorAll( '.remove-button' );
            expect( removeButtons.length ).toBe( 2 );
        } );

        it( 'should display correct URL text for each item', () => {
            const urls = [ 'youtube.com', 'twitter.com' ];

            renderUrlList( urls );

            const urlTexts = urlList.querySelectorAll( '.url-text' );
            expect( urlTexts[ 0 ].textContent ).toBe( 'youtube.com' );
            expect( urlTexts[ 1 ].textContent ).toBe( 'twitter.com' );
        } );

        it( 'should show empty state when no URLs are blocked', () => {
            renderUrlList( [] );

            expect( emptyState.classList.contains( 'visible' ) ).toBe( true );
        } );

        it( 'should hide empty state when URLs are blocked', () => {
            renderUrlList( [ 'youtube.com' ] );

            expect( emptyState.classList.contains( 'visible' ) ).toBe( false );
        } );
    } );

    it( 'should label single-page entries and remove them by their stored value', async () => {
        chrome.runtime.sendMessage.mockResolvedValue( { success: true, urls: [] } );
        renderUrlList( [ 'page:https://site.example/post' ] );

        expect( urlList.querySelector( '.url-text' ).textContent ).toBe( 'https://site.example/post (only this page)' );
        urlList.querySelector( '.remove-button' ).click();

        expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
            type: 'removeUrl',
            url: 'page:https://site.example/post'
        } );
    } );

    describe( 'Error and Status Messages', () => {
        it( 'should display error message', () => {
            showError( 'Test error' );

            expect( errorMessage.textContent ).toBe( 'Test error' );
            expect( errorMessage.classList.contains( 'visible' ) ).toBe( true );
        } );

        it( 'should display status message', () => {
            showStatus( 'Settings saved!', 'success' );

            expect( statusMessage.textContent ).toBe( 'Settings saved!' );
            expect( statusMessage.classList.contains( 'success' ) ).toBe( true );
        } );
    } );

    describe( 'Duration Formatting', () => {
        it( 'should format seconds correctly', () => {
            expect( formatDuration( 30 ) ).toBe( '30 seconds' );
            expect( formatDuration( 1 ) ).toBe( '1 second' );
        } );

        it( 'should format minutes correctly', () => {
            expect( formatDuration( 60 ) ).toBe( '1 minute' );
            expect( formatDuration( 120 ) ).toBe( '2 minutes' );
        } );

        it( 'should format minutes and seconds correctly', () => {
            expect( formatDuration( 90 ) ).toBe( '1 min 30 sec' );
            expect( formatDuration( 125 ) ).toBe( '2 min 5 sec' );
        } );
    } );

    describe( 'URL Management', () => {
        it( 'should add URL successfully', async () => {
            urlInput.value = 'newsite.com';

            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true,
                urls: [ 'newsite.com' ]
            } );

            await addUrl();

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                type: 'addUrl',
                url: 'newsite.com'
            } );

            expect( urlInput.value ).toBe( '' );
        } );

        it( 'should show error for empty URL', async () => {
            urlInput.value = '';

            await addUrl();

            expect( errorMessage.textContent ).toBe( 'Please enter a valid URL' );
        } );

        it( 'should remove URL successfully', async () => {
            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true,
                urls: []
            } );

            await removeUrl( 'youtube.com' );

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledWith( {
                type: 'removeUrl',
                url: 'youtube.com'
            } );
        } );

        it( 'should load blocked URLs', async () => {
            chrome.runtime.sendMessage.mockResolvedValue( {
                success: true,
                urls: [ 'youtube.com', 'twitter.com' ]
            } );

            await loadBlockedUrls();

            const listItems = urlList.querySelectorAll( 'li' );
            expect( listItems.length ).toBe( 2 );
        } );
    } );

    describe( 'Settings Management', () => {
        it( 'should load settings', async () => {
            chrome.storage.sync.get.mockResolvedValue( {
                bypassDuration: 300,
                alwaysDarkMode: true,
                darkModeScheduleEnabled: true,
                darkModeStartTime: '20:30',
                darkModeEndTime: '06:15'
            } );

            await loadSettings();

            expect( bypassDurationInput.value ).toBe( '300' );
            expect( alwaysDarkModeToggle.checked ).toBe( true );
            expect( darkModeScheduleToggle.checked ).toBe( false );
            expect( darkModeStartTime.value ).toBe( '20:30' );
            expect( darkModeEndTime.value ).toBe( '06:15' );
        } );

        it( 'should save settings', async () => {
            bypassDurationInput.value = '450';

            chrome.storage.sync.set.mockResolvedValue();

            await saveSettings();

            expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                bypassDuration: 450,
                alwaysDarkMode: false,
                darkModeScheduleEnabled: false,
                darkModeStartTime: '19:00',
                darkModeEndTime: '07:00'
            } );
        } );

        it( 'should enforce minimum bypass duration', async () => {
            bypassDurationInput.value = '5';

            chrome.storage.sync.set.mockResolvedValue();

            await saveSettings();

            expect( bypassDurationInput.value ).toBe( '10' );
            expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                bypassDuration: 10,
                alwaysDarkMode: false,
                darkModeScheduleEnabled: false,
                darkModeStartTime: '19:00',
                darkModeEndTime: '07:00'
            } );
        } );

        it( 'should enforce maximum bypass duration', async () => {
            bypassDurationInput.value = '5000';

            chrome.storage.sync.set.mockResolvedValue();

            await saveSettings();

            expect( bypassDurationInput.value ).toBe( '3600' );
            expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                bypassDuration: 3600,
                alwaysDarkMode: false,
                darkModeScheduleEnabled: false,
                darkModeStartTime: '19:00',
                darkModeEndTime: '07:00'
            } );
        } );

        it( 'should save the dark mode toggle immediately', async () => {
            alwaysDarkModeToggle.checked = true;
            chrome.storage.sync.set.mockResolvedValue();

            await saveAlwaysDarkMode();

            expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                alwaysDarkMode: true,
                darkModeScheduleEnabled: false,
                darkModeStartTime: '19:00',
                darkModeEndTime: '07:00'
            } );
            expect( statusMessage.textContent ).toBe( 'Automatic dark mode enabled.' );
        } );

        it( 'should revert the toggle when saving fails', async () => {
            alwaysDarkModeToggle.checked = true;
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage unavailable' ) );
            jest.spyOn( console, 'error' ).mockImplementation( () => {} );

            await saveAlwaysDarkMode();

            expect( alwaysDarkModeToggle.checked ).toBe( false );
            expect( statusMessage.textContent ).toBe( 'Failed to save dark mode setting' );
            console.error.mockRestore();
        } );

        it( 'should enable a night schedule and disable always-on mode', async () => {
            alwaysDarkModeToggle.checked = true;
            darkModeScheduleToggle.checked = true;
            darkModeStartTime.value = '21:00';
            darkModeEndTime.value = '06:30';
            chrome.storage.sync.set.mockResolvedValue();

            await saveDarkModeSchedule();

            expect( alwaysDarkModeToggle.checked ).toBe( false );
            expect( darkModeStartTime.disabled ).toBe( false );
            expect( chrome.storage.sync.set ).toHaveBeenCalledWith( {
                alwaysDarkMode: false,
                darkModeScheduleEnabled: true,
                darkModeStartTime: '21:00',
                darkModeEndTime: '06:30'
            } );
            expect( statusMessage.textContent ).toBe( 'Night dark mode schedule enabled.' );
        } );
    } );

    describe.each( YOUTUBE_FEATURES )( 'YouTube switch: $name', feature => {
        let toggle;

        beforeEach( () => {
            document.body.insertAdjacentHTML( 'beforeend', settingsHtml.match( /<h2>YouTube<\/h2>[\s\S]*?<\/section>/ )[ 0 ] );
            toggle = document.getElementById( feature.toggleId );
        } );

        it( 'should be on until it has been switched off', async () => {
            expect( toggle.checked ).toBe( true );

            chrome.storage.sync.get.mockResolvedValue( { [ feature.key ]: false } );
            await loadSettings();
            expect( toggle.checked ).toBe( false );

            chrome.storage.sync.get.mockResolvedValue( {} );
            await loadSettings();
            expect( toggle.checked ).toBe( true );
        } );

        it( 'should save only its own setting immediately', async () => {
            chrome.storage.sync.set.mockResolvedValue();
            toggle.checked = false;

            await saveYouTubeFeature( feature );

            expect( chrome.storage.sync.set.mock.calls ).toEqual( [ [ { [ feature.key ]: false } ] ] );
            expect( statusMessage.textContent ).toBe( `${feature.name} turned off.` );
        } );

        it( 'should revert the switch when saving fails', async () => {
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Storage unavailable' ) );
            jest.spyOn( console, 'error' ).mockImplementation( () => {} );
            toggle.checked = false;

            await saveYouTubeFeature( feature );

            expect( toggle.checked ).toBe( true );
            expect( statusMessage.textContent ).toBe( 'Failed to save YouTube setting' );
            console.error.mockRestore();
        } );
    } );
} );
