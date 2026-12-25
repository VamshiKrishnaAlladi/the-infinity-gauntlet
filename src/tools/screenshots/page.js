import '../../screenshot-store.js';
import { createElement } from '../../ui/elements.js';
import { createSection, createTextBlock } from '../../ui/page-parts.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const LIBRARY_PAGE = 'src/screenshot-library.html';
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

export async function mountPage( container ) {
    const openLibrary = createElement( 'a', {
        className: 'btn',
        attributes: { href: chrome.runtime.getURL( LIBRARY_PAGE ), target: '_blank' },
        children: [ 'Open library' ]
    } );
    const row = createElement( 'div', { children: [ createTextBlock( 'Your screenshots', await describeStatus() ), openLibrary ] } );
    container.append( createSection( {
        title: 'Library',
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ) ]
    } ) );
}
