import '../../dark-mode.js';
import '../../utils/time-format.js';
import { readSettings, readSettingsWithPrefix, saveSettings } from '../../utils/settings-store.js';

const darkMode = globalThis.InfinityGauntletDarkMode;
const { formatClockTime } = globalThis.InfinityGauntletTimeFormat;
const SITE_PREFIX = darkMode.SITE_PREFERENCE_PREFIX;

export const DEFAULT_SETTINGS = {
    [ darkMode.ALWAYS_DARK_MODE_KEY ]: false,
    [ darkMode.DARK_MODE_SCHEDULE_KEY ]: false,
    [ darkMode.DARK_MODE_START_TIME_KEY ]: darkMode.DEFAULT_DARK_MODE_START_TIME,
    [ darkMode.DARK_MODE_END_TIME_KEY ]: darkMode.DEFAULT_DARK_MODE_END_TIME
};
// What every site without an override gets.
export const DEFAULT_CHOICES = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'scheduled', label: 'Scheduled' }
];
// A site's own choice. 'auto' follows the Default and is never stored; 'on' and 'off' are the saved values.
export const PREFERENCE_OPTIONS = [
    { value: 'auto', label: 'Default' },
    { value: 'off', label: 'Light' },
    { value: 'on', label: 'Dark' }
];
export const OVERRIDE_OPTIONS = PREFERENCE_OPTIONS.filter( ( { value } ) => value !== 'auto' );

export function getDefaultChoice( settings ) {
    if ( settings[ darkMode.ALWAYS_DARK_MODE_KEY ] === true ) return 'dark';
    return settings[ darkMode.DARK_MODE_SCHEDULE_KEY ] === true ? 'scheduled' : 'light';
}

export function getDefaultChanges( choice ) {
    return { [ darkMode.ALWAYS_DARK_MODE_KEY ]: choice === 'dark', [ darkMode.DARK_MODE_SCHEDULE_KEY ]: choice === 'scheduled' };
}

export function getScheduleTimes( settings ) {
    return {
        start: darkMode.normalizeTime( settings[ darkMode.DARK_MODE_START_TIME_KEY ], darkMode.DEFAULT_DARK_MODE_START_TIME ),
        end: darkMode.normalizeTime( settings[ darkMode.DARK_MODE_END_TIME_KEY ], darkMode.DEFAULT_DARK_MODE_END_TIME )
    };
}

export function getSchedule( settings ) {
    if ( settings[ darkMode.ALWAYS_DARK_MODE_KEY ] === true ) return { isAlways: true };
    if ( settings[ darkMode.DARK_MODE_SCHEDULE_KEY ] !== true ) return null;

    const { start, end } = getScheduleTimes( settings );
    return { isAlways: start === end, start: formatClockTime( start ), end: formatClockTime( end ) };
}

export function describeAllSites( settings ) {
    const schedule = getSchedule( settings );
    if ( !schedule ) return 'Light';
    return schedule.isAlways ? 'Dark' : `Scheduled ${schedule.start} to ${schedule.end}`;
}

export function savePreference( key, preference ) {
    return saveSettings( { [ key ]: preference === 'auto' ? undefined : preference } );
}

export function isAppearanceKey( key ) {
    return key in DEFAULT_SETTINGS || key.startsWith( SITE_PREFIX );
}

// Every override, as pairs of its storage key and its choice.
export async function readSitePreferences() {
    return Object.entries( await readSettingsWithPrefix( SITE_PREFIX ) )
        .map( ( [ key, value ] ) => [ key, darkMode.normalizeSitePreference( value ) ] )
        .filter( ( [ , preference ] ) => preference !== 'auto' );
}

export async function describeStatus() {
    const [ settings, sites ] = await Promise.all( [ readSettings( DEFAULT_SETTINGS ), readSitePreferences() ] );
    const count = sites.length === 0 ? '' : ` \u00b7 ${sites.length} override${sites.length === 1 ? '' : 's'}`;
    return `${describeAllSites( settings )}${count}`;
}
