import '../../utils/tool-state.js';
import '../../dark-mode.js';
import { createChoice, createOpenLink } from '../../ui/controls.js';
import { readSettings } from '../../utils/settings-store.js';
import { mountPage } from './page.js';
import {
    DEFAULT_SETTINGS, PREFERENCE_OPTIONS, describeAllSites, describeStatus, getSchedule, savePreference
} from './settings.js';

const darkMode = globalThis.InfinityGauntletDarkMode;
const CONTENT_SCRIPTS = [ 'src/utils/tool-state.js', 'src/dark-mode.js', 'src/dark-mode-content.js' ];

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
    page: 'src/main.html#/appearance',
    description: 'Turn light pages dark. Pages that are already dark stay as they are.',
    contentScripts: [ { matches: [ '<all_urls>' ], js: CONTENT_SCRIPTS } ],
    isAvailable: () => true,
    mountPopupRow,
    describeStatus,
    mountPage
};
