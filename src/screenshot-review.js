import './screenshot-store.js';
import { createEditorCanvas } from './editor/canvas.js';
import { createDraft } from './editor/draft.js';
import { createEdits } from './editor/edits.js';
import { goTo, reload, replaceWith } from './editor/navigation.js';
import { createSelectionBox } from './editor/selection-box.js';
import { createToolbar } from './editor/toolbar.js';
import { createBackLink, createIdleTopBar, createTopBar } from './editor/top-bar.js';
import { getEditorAddress, getLibraryAddress } from './tools/screenshots/addresses.js';
import { canvasToBlob, createThumbnail } from './tools/screenshots/drawing.js';
import { exportCanvas, exportOriginal } from './tools/screenshots/export.js';
import { findScreenshots } from './tools/screenshots/finding.js';
import { readScreenshotSettings } from './tools/screenshots/settings.js';
import { createButton } from './ui/controls.js';
import { createElement } from './ui/elements.js';
import { createProblemLine } from './ui/page-parts.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const DELETED_TEXT = 'This screenshot was deleted in another tab, so changes can\u2019t be saved. You can still copy or export it.';

function announce( message ) {
    document.getElementById( 'announcement' ).textContent = message;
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
        action: createBackLink( 'btn' )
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
    try {
        return await readScreenshotSettings();
    } catch ( error ) {
        console.error( 'Editor: Error reading the settings:', error );
        return { redactionStyle: 'solid' };
    }
}

async function copyImage( canvas ) {
    if ( !navigator.clipboard?.write || typeof ClipboardItem !== 'function' ) {
        throw new Error( 'This browser can\u2019t copy images.' );
    }
    // The write has to start during the click, so it gets the image as a promise.
    await navigator.clipboard.write( [ new ClipboardItem( { 'image/png': canvasToBlob( canvas ) } ) ] );
}

function isTyping( target ) {
    return target.matches?.( 'input, textarea' );
}

function setUpKeyboard( { edits, state } ) {
    document.addEventListener( 'keydown', event => {
        if ( isTyping( event.target ) || state.isDragging ) return;
        const key = event.key.toLowerCase();
        const hasCommand = event.metaKey || event.ctrlKey;
        let action = null;
        if ( key === 'delete' || key === 'backspace' ) action = edits.removeSelected;
        else if ( hasCommand && ( key === 'y' || ( key === 'z' && event.shiftKey ) ) ) action = edits.redo;
        else if ( hasCommand && key === 'z' ) action = edits.undo;
        if ( !action ) return;
        event.preventDefault();
        action();
    } );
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

// If saving fails, leaving still works, and the browser asks first.
async function saveAndGo( draft, address ) {
    await draft.flush().catch( () => { } );
    goTo( address );
}

async function getNeighbours( id ) {
    const items = findScreenshots( await screenshotStore.listScreenshotLibraryItems() );
    return { items, index: items.findIndex( item => item.id === id ) };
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
            if ( !window.confirm( `Delete \u201c${content.title}\u201d? This can\u2019t be undone.` ) ) return;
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

async function openEditor( item, image, { redactionStyle } ) {
    const state = { tool: 'redact', redactionStyle, isDragging: false };
    const content = { title: item.title };
    const problem = createProblemLine();
    problem.element.classList.add( 'eproblem' );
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
    showParts( topBar.element, toolbar.element, problem.element, stage );
    showTitle();
    topBar.showStatus( 'saved' );
    canvas.fit();
    update( true );
    toolbar.setTool( state.tool );
    window.addEventListener( 'resize', () => {
        canvas.fit();
        selectionBox.update( canvas, state.isDragging );
    } );
    setUpKeyboard( { edits, state } );
    setUpLeaving( draft );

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
