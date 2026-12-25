import { containsPoint } from './geometry.js';

const MAX_HISTORY_STATES = 100;

export function isRedaction( edit ) {
    return edit?.kind === 'rect' && edit.tool !== 'highlight';
}

function createEditId() {
    return crypto.randomUUID?.() || `edit-${Date.now()}-${Math.random().toString( 36 ).slice( 2 )}`;
}

// The edits on one screenshot, which of them is selected, and undo. onChange runs after every change
// and says whether it needs saving, which selecting something doesn't.
export function createEdits( savedEdits, onChange ) {
    let edits = JSON.parse( JSON.stringify( savedEdits ) ).map( edit => ( { id: createEditId(), ...edit } ) );
    let selectedId = null;
    let undoStack = [];
    let redoStack = [];

    function takeSnapshot() {
        return JSON.stringify( { edits, selectedId } );
    }

    function remember() {
        undoStack = [ ...undoStack, takeSnapshot() ].slice( -MAX_HISTORY_STATES );
        redoStack = [];
    }

    function restore( from, to ) {
        if ( from.length === 0 ) return;
        to.push( takeSnapshot() );
        ( { edits, selectedId } = JSON.parse( from.pop() ) );
        onChange( { needsSaving: true } );
    }

    const getSelected = () => edits.find( edit => edit.id === selectedId ) || null;

    return {
        getAll: () => edits,
        getSelected,
        canUndo: () => undoStack.length > 0,
        canRedo: () => redoStack.length > 0,
        undo: () => restore( undoStack, redoStack ),
        redo: () => restore( redoStack, undoStack ),

        select( id ) {
            selectedId = id;
            onChange( { needsSaving: false } );
        },

        // Only boxes can be selected, and the one drawn last is on top.
        findAt: point => edits.findLast( edit => edit.kind === 'rect' && containsPoint( edit.rect, point ) ) || null,

        add( edit ) {
            remember();
            const added = { id: createEditId(), ...edit };
            edits.push( added );
            selectedId = added.kind === 'rect' ? added.id : null;
            onChange( { needsSaving: true } );
        },

        // Called once when a drag starts, so the whole drag is one undo step.
        startChange: remember,

        setRect( id, rect ) {
            edits.find( edit => edit.id === id ).rect = rect;
            onChange( { needsSaving: true } );
        },

        setSelectedStyle( mode ) {
            const selected = getSelected();
            if ( !isRedaction( selected ) || selected.mode === mode ) return;
            remember();
            getSelected().mode = mode;
            onChange( { needsSaving: true } );
        },

        removeSelected() {
            if ( !getSelected() ) return;
            remember();
            edits = edits.filter( edit => edit.id !== selectedId );
            selectedId = null;
            onChange( { needsSaving: true } );
        },

        reset() {
            if ( edits.length === 0 ) return;
            remember();
            edits = [];
            selectedId = null;
            onChange( { needsSaving: true } );
        }
    };
}
