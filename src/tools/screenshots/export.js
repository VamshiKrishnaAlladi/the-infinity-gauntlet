import '../../screenshot-store.js';
import '../../utils/time-format.js';
import { askInDialog } from '../../ui/dialog.js';
import { canvasToBlob, renderEditedCanvas } from './drawing.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const { getScreenshotFilename } = globalThis.InfinityGauntletTimeFormat;
const URL_LIFETIME_MS = 60000;

async function downloadImage( blob, { title, createdAt }, suffix = '' ) {
    const filename = getScreenshotFilename( title, {
        date: new Date( createdAt || Date.now() ),
        includeTimestamp: await screenshotStore.shouldIncludeCaptureTime(),
        suffix
    } );
    const url = URL.createObjectURL( blob );
    try {
        await chrome.downloads.download( { url, filename, saveAs: false } );
    } finally {
        setTimeout( () => URL.revokeObjectURL( url ), URL_LIFETIME_MS );
    }
}

export async function exportCanvas( canvas, item ) {
    await downloadImage( await canvasToBlob( canvas ), item );
}

export async function exportEdited( item ) {
    await exportCanvas( await renderEditedCanvas( item ), item );
}

// Resolves to whether it was exported. The file name says "original", so it can't be mistaken for the covered one.
export async function exportOriginal( item ) {
    const hasEdits = item.edits.length > 0;
    if ( hasEdits && await askInDialog( {
        title: 'Export the original image?',
        text: 'It shows everything you covered.',
        choices: [ { value: 'cancel', label: 'Cancel' }, { value: 'export', label: 'Export original' } ],
        focusValue: 'cancel'
    } ) !== 'export' ) return false;
    await downloadImage( item.originalBlob, item, 'original' );
    return true;
}
