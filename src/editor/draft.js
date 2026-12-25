import '../screenshot-store.js';
import { createThumbnail } from '../tools/screenshots/drawing.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const SAVE_DELAY_MS = 800;

async function tryThumbnail( canvas ) {
    try {
        return await createThumbnail( canvas );
    } catch ( error ) {
        // The edits matter more. The library draws a missing picture again.
        console.error( 'Editor: Error drawing the preview:', error );
        return undefined;
    }
}

// Saves changes shortly after they are made. getContent returns { title, edits, canvas }.
export function createDraft( { id, getContent, onStatus } ) {
    let version = 0;
    let savedVersion = 0;
    let saving = null;
    let timer = null;

    async function save() {
        const savingVersion = version;
        const { title, edits, canvas } = getContent();
        const savedEdits = JSON.parse( JSON.stringify( edits ) );
        try {
            const thumbnailBlob = await tryThumbnail( canvas );
            await screenshotStore.updateScreenshotLibraryItem( id, { title, edits: savedEdits, thumbnailBlob } );
        } catch ( error ) {
            onStatus( { state: 'failed', error } );
            throw error;
        }
        savedVersion = savingVersion;
        if ( version === savedVersion ) onStatus( { state: 'saved' } );
    }

    const isSaved = () => version === savedVersion;

    async function flush() {
        clearTimeout( timer );
        while ( saving || !isSaved() ) {
            saving ||= save().finally( () => { saving = null; } );
            await saving;
        }
    }

    return {
        isSaved,
        flush,
        touch() {
            version++;
            onStatus( { state: 'saving' } );
            clearTimeout( timer );
            timer = setTimeout( () => flush().catch( error => console.error( 'Editor: Error saving:', error ) ), SAVE_DELAY_MS );
        },
        // For a screenshot that is about to be deleted.
        async discard() {
            clearTimeout( timer );
            savedVersion = version;
            await saving?.catch( () => { } );
        }
    };
}
