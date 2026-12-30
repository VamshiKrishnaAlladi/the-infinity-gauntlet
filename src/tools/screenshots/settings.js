import '../../screenshot-store.js';
import { readSettings, saveSettings } from '../../utils/settings-store.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const CAPTURE_MODE_KEY = 'screenshotCaptureMode';
const REDACTION_STYLE_KEY = 'screenshotRedactionStyle';

export const CAPTURE_MODES = [
    { value: 'full-page', label: 'Full page', hint: 'Scrolls and joins the whole page' },
    { value: 'visible-area', label: 'Visible area', hint: 'Only what you see now' }
];
export const REDACTION_STYLES = [
    { value: 'solid', label: 'Solid', hint: 'A plain black box' },
    { value: 'mosaic', label: 'Mosaic', hint: 'Large squares' },
    { value: 'blur', label: 'Blur', hint: 'Soft and out of focus' }
];
export const REDACTION_NOTE = 'Solid is safest. Text under Mosaic or Blur may still be readable.';
export const CAPTURE_TIME_LABEL = 'Add the capture time to the file name';

const DEFAULTS = { [ CAPTURE_MODE_KEY ]: 'full-page', [ REDACTION_STYLE_KEY ]: 'solid' };

function getKnownValue( options, value ) {
    return options.some( option => option.value === value ) ? value : options[ 0 ].value;
}

export async function readScreenshotSettings() {
    const stored = await readSettings( DEFAULTS );
    return {
        captureMode: getKnownValue( CAPTURE_MODES, stored[ CAPTURE_MODE_KEY ] ),
        redactionStyle: getKnownValue( REDACTION_STYLES, stored[ REDACTION_STYLE_KEY ] )
    };
}

export function saveCaptureMode( mode ) {
    return saveSettings( { [ CAPTURE_MODE_KEY ]: mode } );
}

export function saveRedactionStyle( style ) {
    return saveSettings( { [ REDACTION_STYLE_KEY ]: style } );
}

export function saveIncludeCaptureTime( isIncluded ) {
    return chrome.storage.local.set( { [ screenshotStore.INCLUDE_CAPTURE_TIME_KEY ]: isIncluded } );
}

export function isScreenshotSettingKey( key ) {
    return key in DEFAULTS || key === screenshotStore.INCLUDE_CAPTURE_TIME_KEY;
}
