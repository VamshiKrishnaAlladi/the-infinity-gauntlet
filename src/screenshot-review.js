import './screenshot-store.js';
import { createEditorCanvas } from './editor/canvas.js';
import { createDraft } from './editor/draft.js';
import { createEdits } from './editor/edits.js';
import { setUpEditKeys, setUpPictureKeys } from './editor/keyboard.js';
import { goTo, reload, replaceWith } from './editor/navigation.js';
import { createSelectionBox } from './editor/selection-box.js';
import { createToolbar } from './editor/toolbar.js';
import { createIdleTopBar, createLibraryLink, createTopBar } from './editor/top-bar.js';
import { getEditorAddress, getLibraryAddress } from './tools/screenshots/addresses.js';
import { canvasToBlob, createThumbnail } from './tools/screenshots/drawing.js';
import { exportCanvas, exportOriginal } from './tools/screenshots/export.js';
import { findScreenshots } from './tools/screenshots/finding.js';
import { readScreenshotSettings, saveIncludeCaptureTime } from './tools/screenshots/settings.js';
import { createButton } from './ui/controls.js';
import { askToDelete } from './ui/dialog.js';
import { createElement, createIcon } from './ui/elements.js';
import { createProblemLine, createRefresher } from './ui/page-parts.js';
import { watchStorage } from './utils/settings-store.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const DELETED_TEXT = 'This screenshot was deleted in another tab, so changes can\u2019t be saved. You can still copy or export it.';

// The same text twice in a row isn't read out again, so the second one is made to differ.
function announce( message ) {
    const element = document.getElementById( 'announcement' );
    element.textContent = element.textContent === message ? `${message}\u00a0` : message;
}

function showParts( ...parts ) {
    document.getElementById( 'editor' ).replaceChildren( ...parts );
}

function createStage( ...children ) {
    return createElement( 'main', { className: 'stage', children } );
}

function showMessage( { title, text, action } ) {
    showParts( createIdleTopBar(), createStage( createElement( 'div', {
        className: 'box empty',
        children: [ createElement( 'h1', { children: [ title ] } ), createElement( 'p', { className: 'muted', children: [ text ] } ), action ]
    } ) ) );
}

function showMissing() {
    showMessage( {
        title: 'This screenshot isn\u2019t in the library',
        text: 'It may have been deleted in another tab.',
        action: createLibraryLink()
    } );
}

function showLoadFailure( error ) {
    console.error( 'Editor: Error opening the screenshot:', error );
    showMessage( {
        title: 'This screenshot didn\u2019t open',
        text: 'Try again, or restart Chrome if this keeps happening.',
        action: createButton( { label: 'Try again', onClick: reload } )
    } );
}

async function readSettings() {
    const isTimeIncluded = await screenshotStore.shouldIncludeCaptureTime();
    try {
        return { ...await readScreenshotSettings(), isTimeIncluded };
    } catch ( error ) {
        console.error( 'Editor: Error reading the settings:', error );
        return { redactionStyle: 'solid', isTimeIncluded };
    }
}

async function copyImage( canvas ) {
    if ( !navigator.clipboard?.write || typeof ClipboardItem !== 'function' ) {
        throw new Error( 'This browser can\u2019t copy images.' );
    }
    // The write has to start during the click, so it gets the image as a promise.
    await navigator.clipboard.write( [ new ClipboardItem( { 'image/png': canvasToBlob( canvas ) } ) ] );
}

function setUpLeaving( draft ) {
    window.addEventListener( 'beforeunload', event => {
        if ( draft.isSaved() ) return;
        event.preventDefault();
        draft.flush().catch( () => { } );
    } );
    document.addEventListener( 'visibilitychange', () => {
        if ( document.visibilityState === 'hidden' ) draft.flush().catch( () => { } );
    } );
    // The browser can bring back an old copy of this page, from before a change made elsewhere.
    window.addEventListener( 'pageshow', event => { if ( event.persisted ) reload(); } );
}

// The Options tab has the same setting, and can be open at the same time.
function watchCaptureTime( onChange ) {
    watchStorage( {
        areas: [ 'local' ],
        isRelevant: key => key === screenshotStore.INCLUDE_CAPTURE_TIME_KEY,
        onChange: createRefresher( async () => onChange( await screenshotStore.shouldIncludeCaptureTime() ) ),
        signal: new AbortController().signal
    } );
}

// If saving fails, leaving still works, and the browser asks first.
async function saveAndGo( draft, address ) {
    await draft.flush().catch( () => { } );
    goTo( address );
}

async function getNeighbours( id ) {
    const items = findScreenshots( await screenshotStore.listScreenshotLibraryItems() );
    return { items, index: items.findIndex( item => item.id === id ) };
}

// It stays while the picture is edited, because the picture stays incomplete.
function createNoteLine( text ) {
    if ( !text ) return null;
    announce( text );
    return createElement( 'p', { className: 'enote', children: [ createIcon( 'alert' ), createElement( 'span', { children: [ text ] } ) ] } );
}

function createActions( { item, content, draft, problem, canvas, edits } ) {
    const getExported = () => ( { ...item, title: content.title, edits: edits.getAll() } );
    return {
        onCopy: () => problem.guard( async () => {
            await copyImage( canvas.full );
            announce( 'Image copied.' );
        }, 'Couldn\u2019t copy the image.' ),
        onExport: () => problem.guard( async () => {
            await exportCanvas( canvas.full, getExported() );
            announce( 'Image exported.' );
        }, 'Couldn\u2019t export the image.' ),
        onExportOriginal: () => problem.guard( async () => {
            if ( await exportOriginal( getExported() ) ) announce( 'Original image exported.' );
        }, 'Couldn\u2019t export the image.' ),
        onDelete: () => problem.guard( async () => {
            if ( !await askToDelete( { title: `Delete \u201c${content.title}\u201d?`, text: 'This can\u2019t be undone.' } ) ) return;
            await screenshotStore.deleteScreenshotLibraryItem( item.id );
            await draft.discard();
            replaceWith( getLibraryAddress() );
        }, 'Couldn\u2019t delete the screenshot.' ),
        onLeave( event ) {
            if ( event.metaKey || event.ctrlKey || event.shiftKey || draft.isSaved() ) return;
            event.preventDefault();
            saveAndGo( draft, getLibraryAddress() );
        },
        onMove: direction => problem.guard( async () => {
            const { items, index } = await getNeighbours( item.id );
            const next = index >= 0 && items[ index + direction ];
            if ( next ) await saveAndGo( draft, getEditorAddress( next.id ) );
        }, 'Couldn\u2019t open the next screenshot.' )
    };
}

async function openEditor( item, image, { redactionStyle, isTimeIncluded } ) {
    const state = { tool: 'redact', redactionStyle, isDragging: false };
    const content = { title: item.title };
    const problem = createProblemLine();
    problem.element.classList.add( 'eproblem' );
    const note = createNoteLine( screenshotStore.CAPTURE_NOTES[ item.note ] );
    const stage = createStage();
    const edits = createEdits( item.edits, ( { needsSaving } ) => {
        if ( needsSaving ) draft.touch();
        update( needsSaving );
    } );
    const canvas = createEditorCanvas( {
        stage, image, edits,
        getTool: () => state.tool,
        getRedactionStyle: () => state.redactionStyle,
        onDragChange( isDragging ) {
            state.isDragging = isDragging;
            selectionBox.update( canvas, isDragging );
        }
    } );
    const draft = createDraft( {
        id: item.id,
        getContent: () => ( { title: content.title, edits: edits.getAll(), canvas: canvas.full } ),
        onStatus: showSaving
    } );
    const selectionBox = createSelectionBox( { edits, onRemoved: () => toolbar.focusTool() } );
    const toolbar = createToolbar( { edits, state, onToolChange() {
        canvas.element.classList.toggle( 'selecting', state.tool === 'select' );
        canvas.show();
    } } );
    const topBar = createTopBar( {
        title: item.title,
        onTitleChange( title ) {
            content.title = title;
            showTitle();
            draft.touch();
        },
        isTimeIncluded,
        onTimeToggle: isIncluded => problem.guard( () => saveIncludeCaptureTime( isIncluded ), 'Couldn\u2019t save it.' ),
        ...createActions( { item, content, draft, problem, canvas, edits } )
    } );

    function showTitle() {
        document.title = `${content.title} - Infinity Gauntlet`;
    }

    function showSaving( { state: saveState, error } ) {
        topBar.showStatus( saveState );
        if ( saveState === 'saved' ) problem.clear();
        if ( saveState !== 'failed' ) return;
        const isDeleted = error.code === screenshotStore.SCREENSHOT_MISSING;
        problem.show( isDeleted ? DELETED_TEXT : `Couldn\u2019t save your changes. ${error.message}` );
    }

    function update( hasNewDrawing ) {
        if ( hasNewDrawing ) canvas.draw();
        else canvas.show();
        toolbar.update();
        selectionBox.update( canvas, state.isDragging );
    }

    async function showPosition() {
        const { items, index } = await getNeighbours( item.id );
        topBar.showPosition( index, items.length );
    }

    stage.append( createElement( 'div', { className: 'paper', children: [ canvas.element, selectionBox.element ] } ) );
    showParts( topBar.element, toolbar.element, ...( note ? [ note ] : [] ), problem.element, stage );
    showTitle();
    topBar.showStatus( 'saved' );
    canvas.fit();
    update( true );
    toolbar.setTool( state.tool );
    window.addEventListener( 'resize', () => {
        canvas.fit();
        selectionBox.update( canvas, state.isDragging );
    } );
    setUpEditKeys( { edits, state, announce } );
    setUpPictureKeys( { canvas, edits, state, toolbar, announce } );
    setUpLeaving( draft );
    watchCaptureTime( topBar.showTimeIncluded );

    if ( !item.isThumbnailCurrent ) {
        await screenshotStore.saveScreenshotThumbnail( item.id, {
            thumbnailBlob: await createThumbnail( canvas.full ), updatedAt: item.updatedAt
        } );
    }
    await showPosition();
}

async function start() {
    showParts( createIdleTopBar(), createStage() );
    const id = new URLSearchParams( window.location.search ).get( 'id' );
    let opened;
    try {
        const item = id && await screenshotStore.getScreenshotLibraryItem( id );
        if ( !item ) {
            showMissing();
            return;
        }
        opened = [ item, await createImageBitmap( item.originalBlob ), await readSettings() ];
    } catch ( error ) {
        showLoadFailure( error );
        return;
    }
    await openEditor( ...opened ).catch( error => console.error( 'Editor: Error finishing the setup:', error ) );
}

export const ready = start();
