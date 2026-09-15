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
} );
