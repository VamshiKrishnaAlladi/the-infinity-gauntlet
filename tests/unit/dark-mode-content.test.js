require( '../../src/utils/tool-state' );
require( '../../src/dark-mode' );

const {
    applyDarkModeWhenReady,
    applyStoredDarkMode,
    clearScheduleRefresh,
    handleDarkModeSettingChange
} = require( '../../src/dark-mode-content' );

describe( 'Automatic Dark Mode', () => {
    afterEach( () => {
        globalThis.InfinityGauntletDarkMode.applyDarkMode( false );
        clearScheduleRefresh();
        document.body.style.backgroundColor = '';
        document.documentElement.style.backgroundColor = '';
    } );

    it( 'should apply the saved preference when a page loads', async () => {
        document.body.style.backgroundColor = 'rgb(255, 255, 255)';
        chrome.storage.sync.get.mockResolvedValue( { alwaysDarkMode: true } );

        await applyStoredDarkMode();

        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( true );
    } );

    it( 'should stop at once when the tool is switched off, even for a site set to On', async () => {
        document.body.style.backgroundColor = 'rgb(255, 255, 255)';
        const saved = { [ globalThis.InfinityGauntletDarkMode.getSitePreferenceKey( window.location.href ) ]: 'on' };
        chrome.storage.sync.get.mockResolvedValue( saved );
        await applyStoredDarkMode();
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( true );

        await handleDarkModeSettingChange( { 'toolEnabled:appearance': { newValue: false } }, 'sync' );
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( false );
    } );

    it( 'should leave pages that are already dark unchanged', async () => {
        document.body.style.backgroundColor = 'rgb(17, 24, 39)';
        chrome.storage.sync.get.mockResolvedValue( { alwaysDarkMode: true } );

        const { applied } = await applyStoredDarkMode();

        expect( applied ).toBe( false );
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( false );
    } );

    it( 'should recognize modern wide-gamut dark colors', () => {
        const color = globalThis.InfinityGauntletDarkMode.parseCssColor(
            'color(display-p3 0.05 0.08 0.12)'
        );

        expect( globalThis.InfinityGauntletDarkMode.getRelativeLuminance( color ) ).toBeLessThan( 0.25 );
    } );

    it( 'should enable an overnight schedule only during the configured hours', () => {
        const settings = {
            darkModeScheduleEnabled: true,
            darkModeStartTime: '19:00',
            darkModeEndTime: '07:00'
        };

        expect( globalThis.InfinityGauntletDarkMode.shouldUseAutomaticDarkMode(
            settings,
            new Date( 2026, 6, 24, 22, 0 )
        ) ).toBe( true );
        expect( globalThis.InfinityGauntletDarkMode.shouldUseAutomaticDarkMode(
            settings,
            new Date( 2026, 6, 25, 6, 59 )
        ) ).toBe( true );
        expect( globalThis.InfinityGauntletDarkMode.shouldUseAutomaticDarkMode(
            settings,
            new Date( 2026, 6, 25, 7, 0 )
        ) ).toBe( false );
        expect( globalThis.InfinityGauntletDarkMode.shouldUseAutomaticDarkMode(
            settings,
            new Date( 2026, 6, 25, 12, 0 )
        ) ).toBe( false );
    } );

    it.each( [
        [ { darkModeScheduleEnabled: true, darkModeStartTime: '09:00', darkModeEndTime: '09:00' }, { alwaysDarkMode: true, darkModeScheduleEnabled: false } ],
        [ { darkModeScheduleEnabled: true }, null ],
        [ { darkModeScheduleEnabled: true, darkModeStartTime: '09:00', darkModeEndTime: '18:00' }, null ],
        [ { alwaysDarkMode: true, darkModeScheduleEnabled: true, darkModeStartTime: '09:00', darkModeEndTime: '09:00' }, null ],
        [ { darkModeStartTime: '09:00', darkModeEndTime: '09:00' }, null ]
    ] )( 'should turn a schedule that ends when it starts into Dark, and leave %j otherwise', ( settings, changes ) => {
        expect( globalThis.InfinityGauntletDarkMode.getScheduleConversion( settings ) ).toEqual( changes );
    } );

    it( 'should calculate the next schedule boundary', () => {
        const now = new Date( 2026, 6, 24, 18, 30 );
        const delay = globalThis.InfinityGauntletDarkMode.getNextScheduleBoundaryDelay( {
            darkModeScheduleEnabled: true,
            darkModeStartTime: '19:00',
            darkModeEndTime: '07:00'
        }, now );

        expect( delay ).toBe( 30 * 60 * 1000 );
    } );

    it( 'should apply at night and restore the page when daytime begins', async () => {
        document.body.style.backgroundColor = 'rgb(255, 255, 255)';
        chrome.storage.sync.get.mockResolvedValue( {
            darkModeScheduleEnabled: true,
            darkModeStartTime: '19:00',
            darkModeEndTime: '07:00'
        } );

        await applyStoredDarkMode( new Date( 2026, 6, 24, 22, 0 ) );
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( true );

        await applyStoredDarkMode( new Date( 2026, 6, 25, 7, 0 ) );
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( false );
    } );

    it( 'should apply and revert dark mode when the setting changes', async () => {
        document.body.style.backgroundColor = 'rgb(255, 255, 255)';
        chrome.storage.sync.get.mockResolvedValue( {} );

        await handleDarkModeSettingChange( {
            alwaysDarkMode: { newValue: true }
        }, 'sync' );
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( true );

        await handleDarkModeSettingChange( {
            alwaysDarkMode: { newValue: false }
        }, 'sync' );
        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( false );
    } );

    it( 'should ignore unrelated storage changes', async () => {
        await applyDarkModeWhenReady( false );

        await handleDarkModeSettingChange( {
            bypassDuration: { newValue: 300 }
        }, 'sync' );

        expect( globalThis.InfinityGauntletDarkMode.getDarkModeState() ).toBe( false );
    } );

    describe( 'Saved choice for a site', () => {
        const { applyDarkMode, getDarkModeState, getSitePreferenceKey, shouldUseDarkMode } =
            globalThis.InfinityGauntletDarkMode;
        const siteKey = getSitePreferenceKey( window.location.href );

        beforeEach( () => {
            document.body.style.backgroundColor = 'rgb(255, 255, 255)';
        } );

        it.each( [
            [ 'https://www.reddit.com/r/all', 'darkModeSite:reddit.com' ],
            [ 'https://old.reddit.com/', 'darkModeSite:old.reddit.com' ],
            [ 'http://localhost:3000/a', 'darkModeSite:localhost:3000' ],
            [ 'file:///tmp/notes.html', 'darkModeSite:file:' ]
        ] )( 'should store the choice for %s under %s', ( url, key ) => {
            expect( getSitePreferenceKey( url ) ).toBe( key );
        } );

        it( 'should let a site choice win over the settings for every site', () => {
            expect( shouldUseDarkMode( {}, 'on' ) ).toBe( true );
            expect( shouldUseDarkMode( { alwaysDarkMode: true }, 'off' ) ).toBe( false );
            expect( shouldUseDarkMode( { alwaysDarkMode: true }, undefined ) ).toBe( true );
            expect( shouldUseDarkMode( { alwaysDarkMode: true }, 'unexpected' ) ).toBe( true );
        } );

        it( 'should darken a site that is always on when it loads', async () => {
            chrome.storage.sync.get.mockResolvedValue( { [ siteKey ]: 'on' } );
            await applyStoredDarkMode();
            expect( chrome.storage.sync.get ).toHaveBeenCalledWith( expect.arrayContaining( [ siteKey ] ) );
            expect( getDarkModeState() ).toBe( true );
        } );

        it( 'should follow the choice as it changes, and return to the settings on Auto', async () => {
            chrome.storage.sync.get.mockResolvedValue( { alwaysDarkMode: true } );

            await handleDarkModeSettingChange( { [ siteKey ]: { newValue: 'off' } }, 'sync' );
            expect( getDarkModeState() ).toBe( false );
            await handleDarkModeSettingChange( { [ siteKey ]: { oldValue: 'off' } }, 'sync' );
            expect( getDarkModeState() ).toBe( true );
        } );

        it( 'should ignore choices made for other sites', async () => {
            applyDarkMode( false );
            expect( handleDarkModeSettingChange( { 'darkModeSite:other.example': { newValue: 'on' } }, 'sync' ) )
                .toBeUndefined();
            expect( getDarkModeState() ).toBe( false );
        } );

        it( 'should remove only the style that the extension added', () => {
            applyDarkMode( true );
            expect( document.getElementById( 'infinity-gauntlet-dark-mode-style' ).textContent ).toContain( 'invert(1)' );
            applyDarkMode( false );
            expect( document.getElementById( 'infinity-gauntlet-dark-mode-style' ) ).toBeNull();
        } );
    } );
} );
