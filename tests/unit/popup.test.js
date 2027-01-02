const { getHiddenFocusable } = require( '../helpers/hidden-focus' );
const fs = require( 'fs' );
const path = require( 'path' );

const POPUP_BODY = fs.readFileSync( path.join( __dirname, '../../src/popup.html' ), 'utf8' )
    .match( /<body>([\s\S]*)<\/body>/ )[ 1 ]
    .replace( /<script[\s\S]*<\/script>/, '' );
const ARTICLE = { id: 7, url: 'https://en.wikipedia.org/wiki/Gauntlet#History', title: 'Gauntlet (glove)' };
const REDDIT = { id: 7, url: 'https://www.reddit.com/r/all', title: 'All' };
const YOUTUBE = { id: 7, url: 'https://www.youtube.com/', title: 'Home' };
const LESSON = { id: 7, url: 'https://www.linkedin.com/learning/learning-python-25309312/learning-python', title: 'Learning Python' };
const CANTRILL_LESSON = { id: 7, url: 'https://learn.cantrill.io/courses/1101194/lectures/25301336', title: 'Welcome' };
const BLOCKED_REDDIT = {
    id: 7,
    url: `chrome-extension://test/src/blocked.html?url=${encodeURIComponent( REDDIT.url )}`,
    title: 'URL Blocked'
};
const FREE = { success: true, matches: [], bypass: null, undo: null };

describe( 'Popup', () => {
    let popup;
    let tab;
    let synced;
    let session;
    let answers;

    // Lets every pending promise settle, including the retry-free message round trips.
    const settle = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };

    function mockStorage() {
        const read = store => async keys => Object.fromEntries(
            keys.filter( key => key in store ).map( key => [ key, store[ key ] ] )
        );
        chrome.storage.sync.get.mockImplementation( read( synced ) );
        chrome.storage.session.get.mockImplementation( read( session ) );
        chrome.storage.sync.set.mockImplementation( async changes => { Object.assign( synced, changes ); } );
        chrome.storage.sync.remove.mockImplementation( async keys => { for ( const key of keys ) delete synced[ key ]; } );
    }

    async function openPopup( activeTab, extraTools = [] ) {
        tab = activeTab;
        document.body.innerHTML = POPUP_BODY;
        jest.isolateModules( () => {
            const { TOOLS } = require( '../../src/tools/registry' );
            for ( const number of extraTools ) {
                TOOLS.push( { ...TOOLS[ 3 ], id: `extra-${number}`, name: `Extra ${number}` } );
            }
            popup = require( '../../src/popup' );
        } );
        await settle();
    }

    const getRow = name => document.querySelector( `.trow[aria-label="${name}"]` );
    const getRowNames = () => [ ...document.querySelectorAll( '.trow' ) ].map( row => row.getAttribute( 'aria-label' ) );
    const getStatus = name => getRow( name ).querySelector( '.status' ).textContent;
    const getButton = ( name, label ) => [ ...getRow( name ).querySelectorAll( 'button' ) ]
        .find( button => button.textContent.startsWith( label ) );
    const getSentMessages = () => chrome.runtime.sendMessage.mock.calls.map( ( [ message ] ) => message );

    async function click( element ) {
        element.focus();
        element.click();
        await settle();
    }

    async function changeCaptureStatus( captureStatus ) {
        const calls = chrome.storage.onChanged.addListener.mock.calls;
        calls.at( -1 )[ 0 ]( { captureStatus: { newValue: captureStatus } }, 'session' );
        await settle();
    }

    beforeEach( () => {
        jest.useFakeTimers( { doNotFake: [ 'queueMicrotask' ] } );
        jest.setSystemTime( new Date( 2026, 0, 1, 12, 0 ) );
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        synced = { darkModeScheduleEnabled: true, darkModeStartTime: '19:00', darkModeEndTime: '07:00' };
        session = {};
        mockStorage();
        answers = { getBlockingStatus: FREE, getBlockedUrls: { success: true, urls: [ 'a.com', 'page:https://b.com/x' ] } };
        chrome.runtime.sendMessage.mockImplementation( async ( { type } ) => answers[ type ] ?? { success: true } );
        chrome.tabs.query.mockImplementation( async () => [ tab ] );
        chrome.scripting.executeScript.mockResolvedValue( [ { result: true } ] );
    } );

    afterEach( () => expect( getHiddenFocusable() ).toEqual( [] ) );

    afterEach( () => {
        jest.useRealTimers();
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    describe( 'on each kind of page', () => {
        it( 'should show one row per tool that works on a website', async () => {
            await openPopup( ARTICLE );

            expect( document.querySelector( 'h1' ).textContent ).toBe( 'en.wikipedia.org' );
            expect( document.querySelector( 'header p' ).textContent ).toBe( 'Gauntlet (glove)' );
            expect( getRowNames() ).toEqual( [ 'Blocking', 'Appearance', 'Screenshots' ] );
            expect( getRowNames().map( getStatus ) ).toEqual( [ 'Not blocked', 'Default \u00b7 dark from 7 PM', 'No screenshots yet' ] );
        } );

        it( 'should show every tool with an Open link on a browser page', async () => {
            await openPopup( { id: 7, url: 'chrome://extensions/' } );

            expect( document.querySelector( 'h1' ).textContent ).toBe( 'Browser page' );
            expect( getRowNames().map( getStatus ) ).toEqual( [
                '1 site, 1 page blocked', 'Scheduled 7 PM to 7 AM', 'No screenshots yet', 'No Shorts on Home'
            ] );
            expect( [ ...document.querySelectorAll( '.ctl a' ) ].map( link => link.getAttribute( 'href' ) ) ).toEqual( [
                'chrome-extension://test/src/main.html#/blocking',
                'chrome-extension://test/src/main.html#/appearance',
                'chrome-extension://test/src/main.html#/screenshots',
                'chrome-extension://test/src/main.html#/youtube'
            ] );
            expect( document.querySelectorAll( '.trow button' ) ).toHaveLength( 0 );
        } );

        it( 'should show the page and placeholder rows before the details arrive', async () => {
            answers.getBlockingStatus = new Promise( () => { } );
            await openPopup( ARTICLE );

            expect( document.querySelector( 'h1' ).textContent ).toBe( 'en.wikipedia.org' );
            expect( getRow( 'Blocking' ).querySelectorAll( '.skeleton' ) ).toHaveLength( 2 );
        } );

        it( 'should keep the other tools working when one cannot load', async () => {
            answers.getBlockingStatus = { success: false, error: 'Worker is gone' };
            await openPopup( ARTICLE );

            expect( getRow( 'Blocking' ).querySelector( '[role="alert"]' ).title ).toBe( 'Worker is gone' );
            expect( getStatus( 'Appearance' ) ).toBe( 'Default \u00b7 dark from 7 PM' );

            answers.getBlockingStatus = FREE;
            await click( getButton( 'Blocking', 'Try again' ) );
            expect( getStatus( 'Blocking' ) ).toBe( 'Not blocked' );
        } );

        it( 'should never treat a page title as markup', async () => {
            await openPopup( { ...ARTICLE, title: '<img src=x onerror=alert(1)>' } );
            expect( document.querySelector( 'header img' ) ).toBeNull();
        } );

        it( 'should follow the tab when it goes to another page', async () => {
            await openPopup( ARTICLE );
            tab = YOUTUBE;
            popup.handleTabUpdated( 99, { url: YOUTUBE.url } );
            await settle();
            expect( getRowNames() ).not.toContain( 'Video' );

            popup.handleTabUpdated( 7, { url: YOUTUBE.url } );
            await settle();
            expect( getRowNames() ).toContain( 'Video' );
        } );

        it( 'should update the title without disturbing an open menu', async () => {
            await openPopup( ARTICLE );
            await click( getRow( 'Blocking' ).querySelector( '[aria-haspopup]' ) );
            popup.handleTabUpdated( 7, { title: 'New title' } );
            await settle();
            expect( document.querySelector( 'header p' ).textContent ).toBe( 'New title' );
            expect( getRow( 'Blocking' ).querySelector( '.menu' ).hidden ).toBe( false );
        } );
    } );

    describe( 'chosen tools', () => {
        const BROWSER_PAGE = { id: 7, url: 'chrome://extensions/' };

        it( 'should follow the chosen order, with new tools last', async () => {
            synced.toolOrder = [ 'youtube', 'gone', 'screenshots', 'blocking' ];
            await openPopup( BROWSER_PAGE );
            expect( getRowNames() ).toEqual( [ 'Video', 'Screenshots', 'Blocking', 'Appearance' ] );
        } );

        it( 'should leave out a tool that is switched off', async () => {
            synced[ 'toolEnabled:appearance' ] = false;
            await openPopup( ARTICLE );
            expect( getRowNames() ).toEqual( [ 'Blocking', 'Screenshots' ] );
        } );

        it( 'should say so when no tool is on for the page', async () => {
            for ( const id of [ 'blocking', 'appearance', 'screenshots' ] ) synced[ `toolEnabled:${id}` ] = false;
            await openPopup( ARTICLE );
            expect( document.querySelector( '.no-tools' ).textContent ).toContain( 'No tool is on for this page.' );
        } );

        it( 'should show every tool when the choices cannot be read', async () => {
            const read = chrome.storage.sync.get.getMockImplementation();
            chrome.storage.sync.get.mockImplementation( async keys => {
                if ( keys.includes( 'toolOrder' ) ) throw new Error( 'Storage unavailable' );
                return read( keys );
            } );
            await openPopup( BROWSER_PAGE );
            expect( getRowNames() ).toHaveLength( 4 );
        } );

        it( 'should put everything after the sixth row under More tools', async () => {
            const moreButton = () => document.getElementById( 'more-tools' );
            await openPopup( BROWSER_PAGE );
            expect( moreButton().hidden ).toBe( true );

            await openPopup( BROWSER_PAGE, [ 1, 2, 3, 4 ] );
            expect( document.querySelectorAll( '#tool-rows .trow' ) ).toHaveLength( 6 );
            expect( moreButton().textContent ).toBe( 'More tools (2)' );
            expect( document.getElementById( 'more-tool-rows' ).hidden ).toBe( true );

            await click( moreButton() );
            expect( moreButton().getAttribute( 'aria-expanded' ) ).toBe( 'true' );
            expect( document.getElementById( 'more-tool-rows' ).hidden ).toBe( false );
            expect( document.querySelectorAll( '#more-tool-rows .trow' ) ).toHaveLength( 2 );
        } );
    } );

    describe( 'Blocking', () => {
        it( 'should block the whole site with the main button', async () => {
            await openPopup( REDDIT );
            await click( getButton( 'Blocking', 'Block site' ) );
            expect( getSentMessages() ).toContainEqual( { type: 'blockFromTab', url: 'reddit.com' } );
        } );

        it( 'should block only this page from the menu', async () => {
            await openPopup( ARTICLE );
            await click( getRow( 'Blocking' ).querySelector( '[aria-haspopup]' ) );
            expect( getButton( 'Blocking', 'Whole site' ).textContent ).toContain( 'en.wikipedia.org and its subdomains' );
            expect( getButton( 'Blocking', 'Only this page' ).textContent ).toContain( 'en.wikipedia.org/wiki/Gauntlet' );

            await click( getButton( 'Blocking', 'Only this page' ) );
            expect( getSentMessages() ).toContainEqual( {
                type: 'blockFromTab', url: 'page:https://en.wikipedia.org/wiki/Gauntlet'
            } );
        } );

        it( 'should explain a failed block and allow another try', async () => {
            await openPopup( REDDIT );
            answers.blockFromTab = { success: false, error: 'Storage full' };
            await click( getButton( 'Blocking', 'Block site' ) );
            expect( getRow( 'Blocking' ).querySelector( '[role="alert"]' ).title ).toBe( 'Storage full' );
            expect( getButton( 'Blocking', 'Block site' ).disabled ).toBe( false );
        } );

        it( 'should count down the undo, then show the site as blocked', async () => {
            const undo = { entry: 'reddit.com', expiresAt: Date.now() + 10000 };
            answers.getBlockingStatus = { ...FREE, matches: [ 'reddit.com' ], undo };
            await openPopup( BLOCKED_REDDIT );
            expect( getStatus( 'Blocking' ) ).toBe( 'Blocked just now' );
            expect( getButton( 'Blocking', 'Undo' ).textContent ).toBe( 'Undo10' );

            jest.advanceTimersByTime( 1000 );
            expect( getButton( 'Blocking', 'Undo' ).textContent ).toBe( 'Undo9' );

            answers.getBlockingStatus = { ...FREE, matches: [ 'reddit.com' ] };
            jest.advanceTimersByTime( 9000 );
            await settle();
            expect( getStatus( 'Blocking' ) ).toBe( 'Whole site blocked' );
        } );

        it( 'should show only the earned time left on a Spend site while a loan is owed', async () => {
            answers.getBlockingStatus = { ...FREE, earnedTime: { role: 'spend', balanceMs: 265000, shownMs: 265000, groups: [
                { name: 'Fun', balanceMs: 265000, debtMs: 26000 }
            ] } };
            await openPopup( YOUTUBE );
            expect( getStatus( 'Blocking' ) ).toBe( '4:25 of earned time left' );
            expect( document.querySelector( '.num.owed' ) ).toBeNull();
        } );

        it( 'should split a Spend site\u2019s time by group in the same signed figures', async () => {
            answers.getBlockingStatus = { ...FREE, earnedTime: { role: 'spend', balanceMs: 60000, isOut: false, groups: [
                { name: 'Fun', balanceMs: 90000, loanMs: 0 }, { name: 'Books', balanceMs: -30000, loanMs: 0 }
            ] } };
            await openPopup( YOUTUBE );
            expect( getStatus( 'Blocking' ) ).toBe( '1:00 of earned time left (Fun 1:30, Books \u22120:30)' );
        } );

        it( 'should show borrowed time on a Spend site below zero', async () => {
            answers.getBlockingStatus = { ...FREE, earnedTime: { role: 'spend', balanceMs: -120000, isOut: false, groups: [
                { name: 'Fun', balanceMs: -120000, loanMs: 300000 }
            ] } };
            await openPopup( YOUTUBE );
            expect( getStatus( 'Blocking' ) ).toBe( '\u22122:00 borrowed' );
        } );

        it( 'should show what an Earn site\u2019s group owes as time below zero', async () => {
            answers.getBlockingStatus = { ...FREE, earnedTime: { role: 'earn', balanceMs: -252000, groups: [
                { name: 'Fun', balanceMs: -252000, loanMs: 0 }
            ] } };
            await openPopup( YOUTUBE );
            expect( getStatus( 'Blocking' ) ).toBe( '\u22124:12 owed \u00b7 Earning for Fun' );
            expect( getRow( 'Blocking' ).querySelector( '.ctl' ).textContent ).toBe( 'Open' );
        } );

        it( 'should show the balance an Earn site adds to', async () => {
            answers.getBlockingStatus = { ...FREE, earnedTime: { role: 'earn', balanceMs: 600000, groups: [ { name: 'Fun', balanceMs: 600000, loanMs: 0 } ] } };
            await openPopup( LESSON );
            expect( getStatus( 'Blocking' ) ).toBe( '10:00 \u00b7 Earning for Fun' );
        } );

        it( 'should undo the entry that was just added', async () => {
            answers.getBlockingStatus = {
                ...FREE,
                matches: [ 'reddit.com' ],
                undo: { entry: 'reddit.com', expiresAt: Date.now() + 10000 }
            };
            await openPopup( BLOCKED_REDDIT );
            await click( getButton( 'Blocking', 'Undo' ) );
            expect( getSentMessages() ).toContainEqual( { type: 'undoBlock', url: 'reddit.com' } );
        } );

        it( 'should offer no way past a block, and no capture, on a blocked site', async () => {
            answers.getBlockingStatus = { ...FREE, matches: [ 'reddit.com' ] };
            await openPopup( BLOCKED_REDDIT );

            expect( document.querySelector( 'h1' ).textContent ).toBe( 'reddit.com' );
            expect( document.querySelector( 'header p' ).textContent ).toBe( 'Blocked page' );
            expect( getRow( 'Blocking' ).querySelector( '.ctl' ).textContent ).toBe( 'Open' );
            expect( getRow( 'Screenshots' ).querySelector( '.ctl' ).textContent ).toBe( 'Open' );
        } );

        it( 'should show the time left while a site is allowed, and end it', async () => {
            answers.getBlockingStatus = {
                ...FREE,
                matches: [ 'reddit.com' ],
                bypass: { expiresAt: Date.now() + 522000, durationMs: 900000 }
            };
            await openPopup( REDDIT );
            expect( getStatus( 'Blocking' ) ).toBe( 'Allowed for 8:42 more' );
            expect( getRow( 'Blocking' ).querySelector( '[role="progressbar"] i' ).style.width ).toBe( '58%' );

            jest.advanceTimersByTime( 1000 );
            expect( getStatus( 'Blocking' ) ).toBe( 'Allowed for 8:41 more' );

            await click( getButton( 'Blocking', 'End now' ) );
            expect( getSentMessages() ).toContainEqual( { type: 'endBypass', url: REDDIT.url } );
        } );

        it( 'should end access when the time runs out while the popup is open', async () => {
            answers.getBlockingStatus = {
                ...FREE,
                matches: [ 'reddit.com' ],
                bypass: { expiresAt: Date.now() + 1000, durationMs: 300000 }
            };
            await openPopup( REDDIT );
            answers.getBlockingStatus = { ...FREE, matches: [ 'reddit.com' ] };
            jest.advanceTimersByTime( 1000 );
            await settle();

            expect( getSentMessages() ).toContainEqual( { type: 'endBypass', url: REDDIT.url } );
            expect( getStatus( 'Blocking' ) ).toBe( 'Whole site blocked' );
            expect( getRow( 'Blocking' ).querySelector( '.bar' ) ).toBeNull();
        } );
    } );

    describe( 'Appearance', () => {
        const getPressed = () => getRow( 'Appearance' ).querySelector( '[aria-pressed="true"]' ).textContent;

        it( 'should show Default, Light and Dark, save Light and Dark as overrides, and drop it on Default', async () => {
            await openPopup( REDDIT );
            expect( [ ...getRow( 'Appearance' ).querySelectorAll( 'button' ) ].map( button => button.textContent ) ).toEqual( [ 'Default', 'Light', 'Dark' ] );
            expect( getRow( 'Appearance' ).querySelector( '[role="group"]' ).getAttribute( 'aria-label' ) ).toBe( 'Dark mode on this site' );
            expect( getPressed() ).toBe( 'Default' );

            await click( getButton( 'Appearance', 'Dark' ) );
            expect( synced[ 'darkModeSite:reddit.com' ] ).toBe( 'on' );
            expect( [ getPressed(), getStatus( 'Appearance' ) ] ).toEqual( [ 'Dark', 'Always dark here' ] );

            await click( getButton( 'Appearance', 'Light' ) );
            expect( synced[ 'darkModeSite:reddit.com' ] ).toBe( 'off' );
            expect( [ getPressed(), getStatus( 'Appearance' ) ] ).toEqual( [ 'Light', 'Always light here' ] );

            await click( getButton( 'Appearance', 'Default' ) );
            expect( synced ).not.toHaveProperty( 'darkModeSite:reddit.com' );
            expect( getStatus( 'Appearance' ) ).toBe( 'Default \u00b7 dark from 7 PM' );
        } );

        it( 'should add the script to a tab that was open before the extension loaded', async () => {
            chrome.scripting.executeScript.mockResolvedValue( [ { result: false } ] );
            await openPopup( REDDIT );
            await click( getButton( 'Appearance', 'Dark' ) );
            expect( chrome.scripting.executeScript ).toHaveBeenLastCalledWith( expect.objectContaining( {
                target: { tabId: 7 },
                files: [ 'src/utils/tool-state.js', 'src/dark-mode.js', 'src/dark-mode-content.js' ]
            } ) );
        } );

        it( 'should not touch the blocked page itself', async () => {
            await openPopup( BLOCKED_REDDIT );
            await click( getButton( 'Appearance', 'Dark' ) );
            expect( synced[ 'darkModeSite:reddit.com' ] ).toBe( 'on' );
            expect( chrome.scripting.executeScript ).not.toHaveBeenCalled();
        } );

        it( 'should keep the old choice selected when saving fails', async () => {
            await openPopup( REDDIT );
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Quota reached' ) );
            await click( getButton( 'Appearance', 'Dark' ) );
            expect( getPressed() ).toBe( 'Default' );
            expect( getRow( 'Appearance' ).querySelector( '[role="alert"]' ).title ).toBe( 'Quota reached' );
        } );
    } );

    describe( 'Video', () => {
        it( 'should save each switch and keep the menu open', async () => {
            await openPopup( YOUTUBE );
            await click( getButton( 'Video', 'Options' ) );
            await click( getButton( 'Video', 'Hide Shorts on Home' ) );

            expect( synced.youtubeHideShorts ).toBe( false );
            expect( getButton( 'Video', 'Hide Shorts on Home' ).getAttribute( 'aria-checked' ) ).toBe( 'false' );
            expect( getStatus( 'Video' ) ).toBe( 'Mini player on' );
            expect( getRow( 'Video' ).querySelector( '.menu' ).hidden ).toBe( false );
        } );

        it( 'should not untick a switch that could not be saved', async () => {
            await openPopup( YOUTUBE );
            chrome.storage.sync.set.mockRejectedValue( new Error( 'Quota reached' ) );
            await click( getButton( 'Video', 'Hide Shorts on Home' ) );
            expect( getButton( 'Video', 'Hide Shorts on Home' ).getAttribute( 'aria-checked' ) ).toBe( 'true' );
        } );

        it.each( [
            [ 'LinkedIn Learning', LESSON, 'linkedinLearningMiniPlayer' ], [ 'learn.cantrill.io', CANTRILL_LESSON, 'cantrillMiniPlayer' ]
        ] )( 'should offer only the mini player\u2019s own switch on %s', async ( _, tab, key ) => {
            synced.youtubeMiniPlayer = false;
            await openPopup( tab );
            const options = [ ...getRow( 'Video' ).querySelectorAll( '[role="menuitemcheckbox"]' ) ];
            expect( options.map( option => option.textContent ) ).toEqual( [ 'Mini player button' ] );
            expect( getStatus( 'Video' ) ).toBe( 'Mini player on' );

            await click( options[ 0 ] );
            expect( synced[ key ] ).toBe( false );
            expect( synced.youtubeMiniPlayer ).toBe( false );
            expect( options[ 0 ].getAttribute( 'aria-checked' ) ).toBe( 'false' );
            expect( getStatus( 'Video' ) ).toBe( 'Mini player off' );
        } );

        it( 'should keep every switch on YouTube', async () => {
            await openPopup( YOUTUBE );
            const options = [ ...getRow( 'Video' ).querySelectorAll( '[role="menuitemcheckbox"]' ) ];
            expect( options.map( option => option.textContent ) )
                .toEqual( [ 'Hide Shorts on Home', 'Hide Shorts elsewhere', 'Mini player button' ] );
        } );

        it.each( [
            'https://www.linkedin.com/feed/', 'https://www.linkedin.com/', 'https://example.com/?to=https://www.linkedin.com/learning/'
        ] )( 'should have no row on %s', async url => {
            await openPopup( { ...LESSON, url } );
            expect( getRowNames() ).not.toContain( 'Video' );
        } );
    } );

    describe( 'Screenshots', () => {
        const running = { state: 'running', tabId: 7, phase: 'capturing', position: 5, total: 9 };
        const failed = {
            state: 'failed', tabId: 7, url: REDDIT.url, mode: 'visible-area', reason: 'tab-switched', message: 'You switched tabs.'
        };

        it( 'should capture the full page, or the visible area from the menu', async () => {
            await openPopup( REDDIT );
            await click( getButton( 'Screenshots', 'Capture' ) );
            await click( getButton( 'Screenshots', 'Visible area' ) );
            expect( getSentMessages().filter( message => message.type === 'captureScreenshot' ) ).toEqual( [
                { type: 'captureScreenshot', mode: 'full-page' },
                { type: 'captureScreenshot', mode: 'visible-area' }
            ] );
        } );

        it( 'should capture what Options says when the button itself is clicked', async () => {
            synced.screenshotCaptureMode = 'visible-area';
            await openPopup( REDDIT );
            await click( getButton( 'Screenshots', 'Capture' ) );
            await click( getButton( 'Screenshots', 'Full page' ) );
            expect( getSentMessages().filter( message => message.type === 'captureScreenshot' ).map( message => message.mode ) )
                .toEqual( [ 'visible-area', 'full-page' ] );
        } );

        it( 'should show a capture that was already running, follow it, and cancel it', async () => {
            session.captureStatus = running;
            await openPopup( REDDIT );
            expect( getStatus( 'Screenshots' ) ).toBe( '5 of 9, stay on this tab' );

            await changeCaptureStatus( { ...running, position: 6 } );
            expect( getStatus( 'Screenshots' ) ).toBe( '6 of 9, stay on this tab' );
            expect( getRow( 'Screenshots' ).querySelector( '[role="progressbar"]' ).getAttribute( 'aria-valuenow' ) ).toBe( '6' );

            await click( getButton( 'Screenshots', 'Cancel' ) );
            expect( getSentMessages() ).toContainEqual( { type: 'cancelCapture' } );
            await changeCaptureStatus( { ...running, phase: 'cancelling' } );
            expect( getButton( 'Screenshots', 'Cancel' ).disabled ).toBe( true );

            await changeCaptureStatus( undefined );
            expect( getButton( 'Screenshots', 'Capture' ) ).toBeDefined();
        } );

        it( 'should say when another tab is being captured', async () => {
            session.captureStatus = { ...running, tabId: 8 };
            await openPopup( REDDIT );
            expect( getStatus( 'Screenshots' ) ).toBe( 'Capturing another tab' );
        } );

        it( 'should show why a capture stopped and retry the same kind', async () => {
            session.captureStatus = failed;
            await openPopup( REDDIT );
            const alert = getRow( 'Screenshots' ).querySelector( '[role="alert"]' );
            expect( alert.textContent ).toContain( 'Stopped: tab changed' );
            expect( alert.title ).toBe( 'You switched tabs.' );

            await click( getButton( 'Screenshots', 'Try again' ) );
            expect( getSentMessages() ).toContainEqual( { type: 'captureScreenshot', mode: 'visible-area' } );
        } );

        it( 'should not show an old failure on another page', async () => {
            session.captureStatus = failed;
            await openPopup( ARTICLE );
            expect( getStatus( 'Screenshots' ) ).toBe( 'No screenshots yet' );
        } );

        it( 'should offer the captured image when the library could not save it', async () => {
            session.captureStatus = { ...failed, reason: 'not-saved', fallbackDownloadId: 'shot-9' };
            await openPopup( REDDIT );
            await click( getButton( 'Screenshots', 'Download' ) );
            expect( getSentMessages() ).toContainEqual( {
                type: 'downloadCapturedScreenshotFallback', fallbackDownloadId: 'shot-9'
            } );
        } );
    } );

    describe( 'Menus', () => {
        const press = key => document.activeElement.dispatchEvent(
            new KeyboardEvent( 'keydown', { key, bubbles: true, cancelable: true } )
        );

        it( 'should move with the arrow keys and close with Escape without closing the popup', async () => {
            await openPopup( REDDIT );
            const trigger = getRow( 'Blocking' ).querySelector( '[aria-haspopup]' );
            await click( trigger );
            expect( document.activeElement.textContent ).toContain( 'Whole site' );

            press( 'ArrowDown' );
            expect( document.activeElement.textContent ).toContain( 'Only this page' );
            press( 'ArrowDown' );
            expect( document.activeElement.textContent ).toContain( 'Whole site' );

            expect( press( 'Escape' ) ).toBe( false );
            expect( trigger.getAttribute( 'aria-expanded' ) ).toBe( 'false' );
            expect( document.activeElement ).toBe( trigger );
        } );

        it( 'should close when focus moves elsewhere', async () => {
            await openPopup( REDDIT );
            await click( getRow( 'Blocking' ).querySelector( '[aria-haspopup]' ) );
            document.getElementById( 'all-tools-link' ).focus();
            expect( getRow( 'Blocking' ).querySelector( '.menu' ).hidden ).toBe( true );
        } );
    } );
} );
