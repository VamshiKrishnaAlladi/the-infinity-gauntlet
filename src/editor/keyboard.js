import { createBox, isRedaction } from './edits.js';
import { growRect, moveRect } from './geometry.js';
import { KEYS_ID, getStyleName } from './toolbar.js';

const STEP = 10;
const SMALL_STEP = 1;
const ANNOUNCE_DELAY_MS = 500;
const ARROWS = {
    ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }
};
const TOOL_KEYS = { s: 'select', r: 'redact', h: 'highlight', p: 'pen' };

function isTyping( target ) {
    return target.matches?.( 'input:not([type="checkbox"]), textarea' );
}

function getName( edit ) {
    return isRedaction( edit ) ? 'Redaction' : 'Highlight';
}

// Undo, redo and removing work wherever the focus is.
export function setUpEditKeys( { edits, state, announce } ) {
    const actions = {
        remove: { run: edits.removeSelected, canRun: () => Boolean( edits.getSelected() ), message: 'Removed.' },
        undo: { run: edits.undo, canRun: edits.canUndo, message: 'Undone.' },
        redo: { run: edits.redo, canRun: edits.canRedo, message: 'Redone.' }
    };

    function getAction( { key, metaKey, ctrlKey, shiftKey } ) {
        const letter = key.toLowerCase();
        if ( letter === 'delete' || letter === 'backspace' ) return actions.remove;
        if ( !metaKey && !ctrlKey ) return null;
        if ( letter === 'y' || ( letter === 'z' && shiftKey ) ) return actions.redo;
        return letter === 'z' ? actions.undo : null;
    }

    document.addEventListener( 'keydown', event => {
        if ( isTyping( event.target ) || state.isDragging ) return;
        const action = getAction( event );
        if ( !action ) return;
        event.preventDefault();
        if ( !action.canRun() ) return;
        action.run();
        announce( action.message );
    } );
}

// Drawing, moving and resizing while the picture has the focus.
export function setUpPictureKeys( { canvas, edits, state, toolbar, announce } ) {
    const picture = canvas.element;
    let announceTimer;

    function announceSoon( message ) {
        clearTimeout( announceTimer );
        announceTimer = setTimeout( () => announce( message ), ANNOUNCE_DELAY_MS );
    }

    // Select is what moves boxes, so that arrow keys never move a redaction by accident while drawing.
    function addBox() {
        edits.add( createBox( state.tool, state.redactionStyle, canvas.getNewBoxRect() ) );
        toolbar.setTool( 'select' );
        announce( `${getName( edits.getSelected() )} added. Arrow keys move it. Shift and arrow keys resize it.` );
    }

    function selectNext( direction ) {
        const next = edits.selectNext( direction );
        if ( !next ) {
            announce( 'There are no boxes to select.' );
            return;
        }
        canvas.reveal( next.edit.rect );
        const style = isRedaction( next.edit ) ? `, ${getStyleName( next.edit.mode )}` : '';
        announce( `${getName( next.edit )}${style}, ${next.position} of ${next.total}` );
    }

    function pressEnter( { shiftKey } ) {
        if ( state.tool === 'select' ) selectNext( shiftKey ? -1 : 1 );
        else if ( state.tool === 'pen' ) announce( 'The pen needs a mouse or trackpad. Press H to highlight instead.' );
        else addBox();
    }

    function changeSelected( { key, shiftKey, altKey } ) {
        const { rect } = edits.getSelected();
        const step = canvas.toPicture( altKey ? SMALL_STEP : STEP );
        const change = { x: ARROWS[ key ].x * step, y: ARROWS[ key ].y * step };
        const changed = shiftKey
            ? growRect( rect, change, canvas.full )
            : moveRect( rect, { x: 0, y: 0 }, change, canvas.full );
        const [ x, y, width, height ] = [ changed.x, changed.y, changed.width, changed.height ].map( Math.round );
        const hasChanged = Object.keys( rect ).some( side => rect[ side ] !== changed[ side ] );
        if ( hasChanged ) edits.changeSelectedByKey( shiftKey ? 'resize' : 'move', changed );
        canvas.reveal( shiftKey ? { x: changed.x + changed.width, y: changed.y + changed.height, width: 0, height: 0 } : changed );
        announceSoon( shiftKey ? `${width} wide, ${height} high` : `${x} from the left, ${y} from the top` );
    }

    function unselect() {
        edits.select( null );
        announce( 'Nothing selected.' );
    }

    function getAction( { key } ) {
        const canChange = state.tool === 'select' && edits.getSelected();
        if ( key === 'Enter' ) return pressEnter;
        if ( ARROWS[ key ] ) return canChange ? changeSelected : null;
        if ( key === 'Escape' ) return edits.getSelected() ? unselect : null;
        const tool = TOOL_KEYS[ key.toLowerCase() ];
        return tool ? () => {
            toolbar.setTool( tool );
            announce( `${tool[ 0 ].toUpperCase()}${tool.slice( 1 )} tool` );
        } : null;
    }

    picture.setAttribute( 'aria-describedby', KEYS_ID );
    picture.addEventListener( 'focus', () => toolbar.showKeys( picture.matches( ':focus-visible' ) ) );
    picture.addEventListener( 'blur', () => toolbar.showKeys( false ) );
    picture.addEventListener( 'keydown', event => {
        if ( state.isDragging || event.metaKey || event.ctrlKey ) return;
        const action = getAction( event );
        if ( !action ) return;
        event.preventDefault();
        toolbar.showKeys( true );
        action( event );
    } );
}
