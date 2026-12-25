import '../../screenshot-store.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const MEGABYTE = 1024 * 1024;

export function formatSize( bytes ) {
    if ( bytes < MEGABYTE ) return 'less than 1 MB';
    if ( bytes < 1024 * MEGABYTE ) return `${Math.round( bytes / MEGABYTE )} MB`;
    return `${( bytes / MEGABYTE / 1024 ).toFixed( 1 )} GB`;
}

export function describeUsage( { itemCount, trackedBytes } ) {
    return itemCount === 0 ? 'No screenshots yet' : `${itemCount} saved, ${formatSize( trackedBytes )} on this computer`;
}

export async function describeStatus() {
    return describeUsage( await screenshotStore.getScreenshotLibraryUsage() );
}
