( function( root ) {
    const DB_NAME = 'infinityGauntletScreenshots';
    const DB_VERSION = 2;
    const LIBRARY_STORE_NAME = 'screenshotLibraryItems';
    const TEMPORARY_STORE_NAME = 'temporaryScreenshots';
    const SCREENSHOT_MISSING = 'screenshot-missing';
    const INCLUDE_CAPTURE_TIME_KEY = 'screenshotIncludeTimestamp';
    const CAPTURE_NOTES = {
        'cut-short': 'This page kept loading more, so the screenshot shows only the first part.',
        'visible-only': 'The extension couldn\u2019t work out where the scrolling part of this page is, so the screenshot shows only its visible part.',
        'stopped-scrolling': 'This page stopped scrolling before its end, so the screenshot is incomplete.'
    };
    const memoryLibraryStore = new Map();

    function hasIndexedDB() {
        return typeof indexedDB !== 'undefined';
    }

    function hasStore( database, storeName ) {
        return database.objectStoreNames.contains( storeName );
    }

    function openDatabase() {
        if ( !hasIndexedDB() ) return Promise.resolve( null );

        return new Promise( ( resolve, reject ) => {
            const request = indexedDB.open( DB_NAME, DB_VERSION );

            request.onupgradeneeded = () => {
                const database = request.result;
                // Unused, but it can still hold pictures from an earlier version, so it is never removed.
                if ( !hasStore( database, TEMPORARY_STORE_NAME ) ) {
                    database.createObjectStore( TEMPORARY_STORE_NAME, { keyPath: 'id' } );
                }
                if ( !hasStore( database, LIBRARY_STORE_NAME ) ) {
                    const libraryStore = database.createObjectStore( LIBRARY_STORE_NAME, { keyPath: 'id' } );
                    libraryStore.createIndex( 'updatedAt', 'updatedAt', { unique: false } );
                    libraryStore.createIndex( 'title', 'title', { unique: false } );
                }
            };
            request.onsuccess = () => resolve( request.result );
            request.onerror = () => reject( request.error );
        } );
    }

    async function withStore( storeName, mode, callback ) {
        const database = await openDatabase();
        if ( !database ) return callback( null );

        return new Promise( ( resolve, reject ) => {
            const transaction = database.transaction( storeName, mode );
            const store = transaction.objectStore( storeName );
            let callbackResult;
            let callbackError;

            transaction.oncomplete = () => {
                database.close();
                if ( callbackError ) {
                    reject( callbackError );
                    return;
                }
                Promise.resolve( callbackResult ).then( resolve, reject );
            };
            transaction.onerror = () => {
                database.close();
                reject( transaction.error );
            };
            transaction.onabort = () => {
                database.close();
                reject( transaction.error || callbackError || new Error( 'Screenshot library transaction was aborted' ) );
            };

            try {
                callbackResult = callback( store );
                Promise.resolve( callbackResult ).catch( error => {
                    callbackError = error;
                    transaction.abort();
                } );
            } catch ( error ) {
                callbackError = error;
                transaction.abort();
            }
        } );
    }

    function requestToPromise( request ) {
        return new Promise( ( resolve, reject ) => {
            request.onsuccess = () => resolve( request.result );
            request.onerror = () => reject( request.error );
        } );
    }

    function createScreenshotId() {
        if ( typeof crypto !== 'undefined' && crypto.randomUUID ) return crypto.randomUUID();
        return `${Date.now()}-${Math.random().toString( 36 ).slice( 2 )}`;
    }

    function normalizeTitle( title ) {
        return ( title || 'Untitled Page' ).replace( /\s+/g, ' ' ).trim() || 'Untitled Page';
    }

    function cloneEdits( edits ) {
        return JSON.parse( JSON.stringify( Array.isArray( edits ) ? edits : [] ) );
    }

    function estimateBlobBytes( blob ) {
        if ( blob && typeof blob.size === 'number' ) return blob.size;
        if ( typeof blob === 'string' ) return blob.length;
        return 0;
    }

    function estimateMetadataBytes( item ) {
        return JSON.stringify( {
            id: item.id,
            title: item.title,
            hostname: item.hostname,
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            edits: item.edits || []
        } ).length;
    }

    function updateItemByteCounts( item ) {
        item.originalBytes = estimateBlobBytes( item.originalBlob );
        item.thumbnailBytes = estimateBlobBytes( item.thumbnailBlob );
        item.metadataBytes = estimateMetadataBytes( item );
        item.totalBytes = item.originalBytes + item.thumbnailBytes + item.metadataBytes;
        return item;
    }

    function dataUrlToBlob( dataUrl ) {
        if ( typeof dataUrl !== 'string' || !dataUrl.includes( ',' ) ) {
            throw new Error( 'Invalid screenshot data URL' );
        }

        const [ header, payload ] = dataUrl.split( ',' );
        const mimeMatch = header.match( /data:([^;]+)/ );
        const mimeType = mimeMatch ? mimeMatch[ 1 ] : 'application/octet-stream';
        const isBase64 = header.includes( ';base64' );
        let bytes;

        if ( isBase64 ) {
            let binary;
            try {
                binary = typeof atob === 'function'
                    ? atob( payload )
                    : Buffer.from( payload, 'base64' ).toString( 'binary' );
            } catch {
                binary = typeof Buffer !== 'undefined'
                    ? Buffer.from( payload, 'base64' ).toString( 'binary' )
                    : payload;
            }
            bytes = new Uint8Array( binary.length );
            for ( let index = 0; index < binary.length; index++ ) {
                bytes[ index ] = binary.charCodeAt( index );
            }
        } else {
            bytes = new TextEncoder().encode( decodeURIComponent( payload ) );
        }

        return new Blob( [ bytes ], { type: mimeType } );
    }

    function cloneLibraryItem( item ) {
        if ( !item ) return null;
        return {
            ...item,
            edits: cloneEdits( item.edits )
        };
    }

    async function createScreenshotLibraryItem( {
        id = createScreenshotId(),
        title,
        hostname,
        originalBlob,
        dataUrl,
        thumbnailBlob,
        edits = [],
        createdAt = Date.now(),
        updatedAt = createdAt,
        note
    } ) {
        const original = originalBlob || ( dataUrl && dataUrlToBlob( dataUrl ) );
        if ( !original ) throw new Error( 'Screenshot image is required' );

        const record = updateItemByteCounts( {
            id,
            title: normalizeTitle( title ),
            ...( hostname && { hostname } ),
            ...( note && { note } ),
            createdAt,
            updatedAt,
            originalBlob: original,
            thumbnailBlob: thumbnailBlob || original,
            isThumbnailCurrent: Boolean( thumbnailBlob ),
            edits: cloneEdits( edits )
        } );

        await withStore( LIBRARY_STORE_NAME, 'readwrite', store => {
            if ( !store ) {
                memoryLibraryStore.set( id, record );
                return undefined;
            }
            store.put( record );
            return undefined;
        } );

        return cloneLibraryItem( record );
    }

    async function getScreenshotLibraryItem( id ) {
        return withStore( LIBRARY_STORE_NAME, 'readonly', async store => {
            if ( !store ) return cloneLibraryItem( memoryLibraryStore.get( id ) );
            return cloneLibraryItem( await requestToPromise( store.get( id ) ) );
        } );
    }

    async function countScreenshotLibraryItems() {
        return withStore( LIBRARY_STORE_NAME, 'readonly', store => (
            store ? requestToPromise( store.count() ) : memoryLibraryStore.size
        ) );
    }

    async function listScreenshotLibraryItems() {
        const records = await withStore( LIBRARY_STORE_NAME, 'readonly', async store => {
            if ( !store ) return Array.from( memoryLibraryStore.values() ).map( cloneLibraryItem );
            return ( await requestToPromise( store.getAll() ) ).map( cloneLibraryItem );
        } );

        return records.sort( ( a, b ) => ( b.updatedAt || 0 ) - ( a.updatedAt || 0 ) || ( b.createdAt || 0 ) - ( a.createdAt || 0 ) );
    }

    async function updateScreenshotLibraryItem( id, updates = {} ) {
        const updatedItem = await withStore( LIBRARY_STORE_NAME, 'readwrite', async store => {
            const current = store
                ? await requestToPromise( store.get( id ) )
                : memoryLibraryStore.get( id );

            if ( !current ) return null;

            const next = {
                ...current
            };
            const updatesDraftContent = Object.prototype.hasOwnProperty.call( updates, 'title' ) ||
                Object.prototype.hasOwnProperty.call( updates, 'edits' );

            if ( Object.prototype.hasOwnProperty.call( updates, 'title' ) ) {
                next.title = normalizeTitle( updates.title );
            }
            if ( Object.prototype.hasOwnProperty.call( updates, 'edits' ) ) {
                next.edits = cloneEdits( updates.edits );
                next.isThumbnailCurrent = false;
            }
            if ( updates.thumbnailBlob ) {
                next.thumbnailBlob = updates.thumbnailBlob;
                next.isThumbnailCurrent = true;
            }

            if ( typeof updates.updatedAt === 'number' ) {
                next.updatedAt = updates.updatedAt;
            } else if ( updatesDraftContent ) {
                next.updatedAt = Date.now();
            }

            updateItemByteCounts( next );

            if ( store ) {
                store.put( next );
            } else {
                memoryLibraryStore.set( id, next );
            }
            return cloneLibraryItem( next );
        } );

        if ( !updatedItem ) {
            throw Object.assign( new Error( 'Screenshot library item not found' ), { code: SCREENSHOT_MISSING } );
        }
        return updatedItem;
    }

    // Skips a picture drawn from an older version of the screenshot, which might not show a new redaction.
    async function saveScreenshotThumbnail( id, { thumbnailBlob, updatedAt } ) {
        await withStore( LIBRARY_STORE_NAME, 'readwrite', async store => {
            const current = store ? await requestToPromise( store.get( id ) ) : memoryLibraryStore.get( id );
            if ( !current || current.updatedAt !== updatedAt ) return;

            const next = updateItemByteCounts( { ...current, thumbnailBlob, isThumbnailCurrent: true } );
            if ( store ) store.put( next );
            else memoryLibraryStore.set( id, next );
        } );
    }

    // Used for every saved file. A missing setting means yes.
    async function shouldIncludeCaptureTime() {
        try {
            const stored = await chrome.storage.local.get( [ INCLUDE_CAPTURE_TIME_KEY ] );
            return stored?.[ INCLUDE_CAPTURE_TIME_KEY ] !== false;
        } catch ( error ) {
            console.error( 'Screenshots: Error reading the file name setting:', error );
            return true;
        }
    }

    async function deleteScreenshotLibraryItem( id ) {
        await withStore( LIBRARY_STORE_NAME, 'readwrite', store => {
            if ( !store ) {
                memoryLibraryStore.delete( id );
                return undefined;
            }
            store.delete( id );
            return undefined;
        } );
    }

    async function getScreenshotLibraryUsage() {
        const items = await listScreenshotLibraryItems();
        const trackedBytes = items.reduce( ( total, item ) => total + ( item.totalBytes || 0 ), 0 );
        return {
            itemCount: items.length,
            trackedBytes
        };
    }

    function __clearMemoryScreenshotLibrary() {
        memoryLibraryStore.clear();
    }

    const api = {
        CAPTURE_NOTES,
        createScreenshotLibraryItem,
        getScreenshotLibraryItem,
        countScreenshotLibraryItems,
        listScreenshotLibraryItems,
        updateScreenshotLibraryItem,
        saveScreenshotThumbnail,
        shouldIncludeCaptureTime,
        deleteScreenshotLibraryItem,
        getScreenshotLibraryUsage,
        createScreenshotId,
        INCLUDE_CAPTURE_TIME_KEY,
        SCREENSHOT_MISSING,
        __clearMemoryScreenshotLibrary
    };

    root.InfinityGauntletScreenshotStore = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
