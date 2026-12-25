import { createButton, createMenuButton } from '../ui/controls.js';
import { createElement, createIcon } from '../ui/elements.js';
import { REDACTION_NOTE, REDACTION_STYLES } from '../tools/screenshots/settings.js';

const TOOLS = [
    { id: 'select', name: 'Select', icon: 'cursor', hint: 'Drag a box to move it, or its handles to resize it' },
    { id: 'redact', name: 'Redact', icon: 'redact', hint: 'Drag over anything you want to hide' },
    { id: 'highlight', name: 'Highlight', icon: 'marker', hint: 'Drag over anything you want to point out' },
    { id: 'pen', name: 'Pen', icon: 'pen', hint: 'Drag to draw' }
];

// A redaction without a known style is drawn as Mosaic.
export function getStyleName( mode ) {
    return ( REDACTION_STYLES.find( style => style.value === mode ) || REDACTION_STYLES[ 1 ] ).label;
}

export function createStyleMenu( { trigger, before, getStyle, onSelect, className } ) {
    return createMenuButton( {
        trigger,
        before,
        className,
        label: 'Redaction style',
        note: REDACTION_NOTE,
        items: () => REDACTION_STYLES.map( ( { value, label, hint } ) => ( {
            label, hint, isChosen: label === getStyleName( getStyle() ), onSelect: () => onSelect( value )
        } ) )
    } );
}

export function createRule() {
    return createElement( 'span', { className: 'rule' } );
}

export function createIconButton( { icon, ariaLabel, onClick } ) {
    return createButton( { ariaLabel, onClick, variant: 'quiet icon-only', children: [ createIcon( icon ) ] } );
}

export function createToolbar( { edits, state, onToolChange } ) {
    const hint = createElement( 'span', { className: 'small muted hint-line' } );
    const buttons = new Map( TOOLS.map( tool => [ tool.id, createButton( {
        variant: 'quiet tool',
        children: [ createIcon( tool.icon ), createElement( 'span', { className: 'name', children: [ tool.name ] } ) ],
        onClick: () => setTool( tool.id )
    } ) ] ) );
    const styleTrigger = createButton( { variant: 'quiet', children: [ createIcon( 'down' ) ] } );
    const undo = createIconButton( { icon: 'undo', ariaLabel: 'Undo', onClick: edits.undo } );
    const redo = createIconButton( { icon: 'redo', ariaLabel: 'Redo', onClick: edits.redo } );
    const reset = createButton( { label: 'Reset', variant: 'quiet', onClick: edits.reset } );

    function setTool( id ) {
        state.tool = id;
        for ( const [ toolId, button ] of buttons ) button.setAttribute( 'aria-pressed', String( toolId === id ) );
        hint.textContent = TOOLS.find( tool => tool.id === id ).hint;
        onToolChange();
    }

    function showStyle() {
        styleTrigger.setAttribute( 'aria-label', `Redaction style: ${getStyleName( state.redactionStyle )}` );
    }

    const redactGroup = createStyleMenu( {
        trigger: styleTrigger,
        before: [ buttons.get( 'redact' ) ],
        className: 'split',
        getStyle: () => state.redactionStyle,
        onSelect( style ) {
            state.redactionStyle = style;
            showStyle();
            setTool( 'redact' );
        }
    } );
    const element = createElement( 'div', {
        className: 'ebar tools',
        attributes: { role: 'toolbar', 'aria-label': 'Editing tools' },
        children: [
            buttons.get( 'select' ), redactGroup, buttons.get( 'highlight' ), buttons.get( 'pen' ),
            createRule(), undo, redo, reset, createElement( 'span', { className: 'grow' } ), hint
        ]
    } );
    showStyle();

    return {
        element,
        setTool,
        focusTool: () => buttons.get( state.tool ).focus(),
        update() {
            undo.disabled = !edits.canUndo();
            redo.disabled = !edits.canRedo();
            reset.disabled = edits.getAll().length === 0;
        }
    };
}
