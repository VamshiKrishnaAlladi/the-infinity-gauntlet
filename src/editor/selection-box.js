import { createButton } from '../ui/controls.js';
import { createElement } from '../ui/elements.js';
import { isRedaction } from './edits.js';
import { createIconButton, createStyleMenu, getStyleName } from './toolbar.js';

const GAP = 14;
const HEIGHT = 40;
const MENU_WIDTH = 240;

// Beside the selected box when there is room, otherwise under it, or above it at the bottom of the picture.
function getPlace( shown, { width, height } ) {
    if ( shown.right + GAP + MENU_WIDTH <= width ) return { left: shown.right + GAP, top: Math.max( 0, shown.top - 8 ) };
    const left = Math.max( 0, Math.min( shown.left, width - MENU_WIDTH ) );
    const isAtBottom = shown.bottom + GAP + HEIGHT > height;
    return { left, top: isAtBottom ? Math.max( 0, shown.top - GAP - HEIGHT ) : shown.bottom + GAP };
}

export function createSelectionBox( { edits, onRemoved } ) {
    const style = createButton( { variant: 'quiet' } );
    const styleMenu = createStyleMenu( {
        trigger: style, getStyle: () => edits.getSelected()?.mode, onSelect: edits.setSelectedStyle
    } );
    const remove = createIconButton( {
        icon: 'trash',
        onClick() {
            edits.removeSelected();
            onRemoved();
        }
    } );
    const element = createElement( 'div', { className: 'box selection-box', children: [ styleMenu, remove ] } );
    element.hidden = true;

    return {
        element,
        update( canvas, isDragging ) {
            const selected = edits.getSelected();
            element.hidden = !selected || isDragging;
            if ( element.hidden ) return;

            const canChangeStyle = isRedaction( selected );
            styleMenu.hidden = !canChangeStyle;
            style.textContent = `Style: ${getStyleName( selected.mode )}`;
            remove.setAttribute( 'aria-label', canChangeStyle ? 'Remove redaction' : 'Remove highlight' );
            const { left, top } = getPlace( canvas.getShownRect( selected.rect ), {
                width: parseFloat( canvas.element.style.width ), height: parseFloat( canvas.element.style.height )
            } );
            element.style.left = `${left}px`;
            element.style.top = `${top}px`;
        }
    };
}
