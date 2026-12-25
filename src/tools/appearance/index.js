import '../../dark-mode.js';
import '../../utils/time-format.js';
import '../../utils/tool-state.js';
import { createChoice, createOpenLink } from '../../ui/controls.js';
import { readSettings, saveSettings } from '../../utils/settings-store.js';

const darkMode = globalThis.InfinityGauntletDarkMode;
const { formatClockTime } = globalThis.InfinityGauntletTimeFormat;
const CONTENT_SCRIPTS = [ 'src/utils/tool-state.js', 'src/dark-mode.js', 'src/dark-mode-content.js' ];
const PREFERENCE_OPTIONS = [
    { value: 'auto', label: 'Auto' },
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' }
];

const DEFAULT_SETTINGS = {
    [ darkMode.ALWAYS_DARK_MODE_KEY ]: false,
    [ darkMode.DARK_MODE_SCHEDULE_KEY ]: false,
    [ darkMode.DARK_MODE_START_TIME_KEY ]: darkMode.DEFAULT_DARK_MODE_START_TIME,
    [ darkMode.DARK_MODE_END_TIME_KEY ]: darkMode.DEFAULT_DARK_MODE_END_TIME
};

function getSchedule( settings ) {
    if ( settings[ darkMode.ALWAYS_DARK_MODE_KEY ] === true ) return { isAlways: true };
    if ( settings[ darkMode.DARK_MODE_SCHEDULE_KEY ] !== true ) return null;

    const start = darkMode.normalizeTime(
        settings[ darkMode.DARK_MODE_START_TIME_KEY ],
        darkMode.DEFAULT_DARK_MODE_START_TIME
    );
    const end = darkMode.normalizeTime(
        settings[ darkMode.DARK_MODE_END_TIME_KEY ],
        darkMode.DEFAULT_DARK_MODE_END_TIME
    );
    return { isAlways: start === end, start: formatClockTime( start ), end: formatClockTime( end ) };
}

export function describeAllSites( settings ) {
    const schedule = getSchedule( settings );
    if ( !schedule ) return 'Only when you turn it on';
    return schedule.isAlways ? 'Dark on every site' : `Dark from ${schedule.start} to ${schedule.end}`;
}

export function describeSitePreference( settings, preference, date = new Date() ) {
    if ( preference === 'on' ) return 'Always dark here';
    if ( preference === 'off' ) return 'Never dark here';

    const schedule = getSchedule( settings );
    if ( !schedule ) return 'Dark mode is off';
    if ( schedule.isAlways ) return 'Dark on every site';
    return darkMode.shouldUseAutomaticDarkMode( settings, date )
        ? `Dark until ${schedule.end}`
        : `Dark from ${schedule.start}`;
}

// A tab opened before the extension was installed or reloaded has no working dark mode script. Once
// added, the script reads the saved choice by itself.
async function ensureContentScript( tabId ) {
    const target = { tabId };
    const [ check ] = await chrome.scripting.executeScript( {
        target,
        injectImmediately: true,
        func: () => Boolean( globalThis.InfinityGauntletDarkMode )
    } );
    if ( check?.result ) return;
    await chrome.scripting.executeScript( { target, injectImmediately: true, files: CONTENT_SCRIPTS } );
}

function savePreference( key, preference ) {
    return saveSettings( { [ key ]: preference === 'auto' ? undefined : preference } );
}

async function mountPopupRow( view, context ) {
    const isBrowserPage = context.kind === 'browser';
    const preferenceKey = isBrowserPage ? null : darkMode.getSitePreferenceKey( context.url );
    const settings = await readSettings( {
        ...DEFAULT_SETTINGS,
        ...( preferenceKey && { [ preferenceKey ]: 'auto' } )
    } );

    if ( isBrowserPage ) {
        view.render( { status: describeAllSites( settings ), control: createOpenLink( appearance ), progress: null } );
        return;
    }

    async function selectPreference( preference ) {
        const isSaved = await view.run(
            () => savePreference( preferenceKey, preference ),
            'Couldn\u2019t save it'
        );
        if ( !isSaved ) return false;

        view.render( { status: describeSitePreference( settings, preference ) } );
        if ( context.kind !== 'blocked' ) {
            await view.run( () => ensureContentScript( context.tabId ), 'Reload the page to see it' );
        }
        return true;
    }

    const preference = darkMode.normalizeSitePreference( settings[ preferenceKey ] );
    view.render( {
        status: describeSitePreference( settings, preference ),
        control: createChoice( {
            label: context.kind === 'file' ? 'Dark mode for local files' : 'Dark mode on this site',
            options: PREFERENCE_OPTIONS,
            selected: preference,
            onSelect: selectPreference
        } ),
        progress: null
    } );
}

export const appearance = {
    id: 'appearance',
    name: 'Appearance',
    stone: 'azure',
    shapes: '<path class="solid" d="M20.500 14.300A9 9 0 1 1 9.700 3.500a7.200 7.200 0 0 0 10.800 10.800z"/><circle class="solid" cx="18" cy="6" r="1.500" stroke="none" opacity=".6"/>',
    page: 'src/settings.html#appearance',
    isAvailable: () => true,
    mountPopupRow
};
