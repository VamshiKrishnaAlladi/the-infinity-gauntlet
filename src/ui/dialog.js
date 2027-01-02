import { createButton } from './controls.js';
import { createElement } from './elements.js';

let dialogCount = 0;

function keepFocusInside( dialog, event ) {
    const buttons = [ ...dialog.querySelectorAll( 'button:not(:disabled)' ) ];
    const index = buttons.indexOf( document.activeElement );
    const next = event.shiftKey ? ( index <= 0 ? buttons.length - 1 : index - 1 ) : ( index + 1 ) % buttons.length;
    buttons[ next ].focus();
    event.preventDefault();
}

// A modal question in the page's own style, in place of window.confirm. Resolves to the chosen choice's value, or to
// null when it is cancelled with Esc. `text` can be left out when the title says it all. `focusValue` is the choice that has focus first; otherwise the first one does.
export function askInDialog( { title, text, choices, focusValue } ) {
    dialogCount += 1;
    const titleId = `dialog-title-${dialogCount}`;
    const textId = `dialog-text-${dialogCount}`;
    const previous = document.activeElement;
    return new Promise( resolve => {
        let isDone = false;
        const buttons = choices.map( ( { value, label, variant } ) => {
            const button = createButton( { label, variant, onClick: () => finish( value ) } );
            button.dataset.value = value;
            return button;
        } );
        const dialog = createElement( 'dialog', {
            className: 'ask-dialog',
            attributes: { 'aria-modal': 'true', 'aria-labelledby': titleId, ...( text && { 'aria-describedby': textId } ) },
            children: [
                createElement( 'h2', { attributes: { id: titleId }, children: [ title ] } ),
                ...( text ? [ createElement( 'p', { className: 'muted', attributes: { id: textId }, children: [ text ] } ) ] : [] ),
                createElement( 'div', { className: 'actions', children: buttons } )
            ]
        } );

        function finish( value ) {
            if ( isDone ) return;
            isDone = true;
            if ( dialog.open && typeof dialog.close === 'function' ) dialog.close();
            dialog.remove();
            if ( previous?.isConnected ) previous.focus();
            resolve( value );
        }

        dialog.addEventListener( 'cancel', event => {
            event.preventDefault();
            finish( null );
        } );
        dialog.addEventListener( 'keydown', event => {
            if ( event.key === 'Escape' ) {
                event.preventDefault();
                finish( null );
            } else if ( event.key === 'Tab' ) keepFocusInside( dialog, event );
        } );
        document.body.append( dialog );
        if ( typeof dialog.showModal === 'function' ) dialog.showModal();
        else dialog.setAttribute( 'open', '' );
        ( buttons.find( button => button.dataset.value === focusValue ) || buttons[ 0 ] ).focus();
    } );
}

// Resolves to whether Delete was chosen. Cancel has focus first, so Enter alone never deletes.
export async function askToDelete( { title, text } ) {
    const choice = await askInDialog( {
        title,
        text,
        choices: [ { value: 'cancel', label: 'Cancel' }, { value: 'delete', label: 'Delete', variant: 'danger' } ],
        focusValue: 'cancel'
    } );
    return choice === 'delete';
}
