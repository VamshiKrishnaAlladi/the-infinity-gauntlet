import '../../screenshot-store.js';
import { createElement } from '../../ui/elements.js';
import { createThumbnail, renderEditedCanvas } from './drawing.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;

// Small pictures of saved screenshots. One saved by an older version may be tiny or may not show the
// redactions yet, so nothing is shown until it has been drawn again.
export function createPictures( signal ) {
    const urls = [];
    let drawing = Promise.resolve();
    signal.addEventListener( 'abort', () => urls.forEach( url => URL.revokeObjectURL( url ) ), { once: true } );

    function show( picture, blob ) {
        const url = URL.createObjectURL( blob );
        urls.push( url );
        picture.replaceChildren( createElement( 'img', { attributes: { src: url, alt: '' } } ) );
    }

    async function redraw( picture, item ) {
        if ( signal.aborted ) return;
        const thumbnailBlob = await createThumbnail( await renderEditedCanvas( item ) );
        if ( !signal.aborted ) show( picture, thumbnailBlob );
        await screenshotStore.saveScreenshotThumbnail( item.id, { thumbnailBlob, updatedAt: item.updatedAt } );
    }

    return function createPicture( item ) {
        const picture = createElement( 'span', { className: 'pic' } );
        if ( item.isThumbnailCurrent ) {
            show( picture, item.thumbnailBlob );
        } else {
            // One at a time, because a long page needs a lot of memory while it is drawn.
            drawing = drawing.then( () => redraw( picture, item ) )
                .catch( error => console.error( 'Main page: Error drawing a screenshot preview:', error ) );
        }
        return picture;
    };
}
