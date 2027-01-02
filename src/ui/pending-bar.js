import { cancelSlowChange, getSlowChange, watchSlowChanges } from '../utils/slow-changes.js';
import { createButton } from './controls.js';
import { createElement } from './elements.js';

// Says what is about to change and in how long, with a way to stop it. When it goes away it
// hands the focus on with `returnFocus`.
export function createPendingBar( { id, describe, signal, returnFocus } ) {
    const text = createElement( 'span' );
    const count = createElement( 'b', { className: 'num' } );
    const element = createElement( 'div', {
        className: 'pending',
        children: [
            createElement( 'span', { className: 'grow', children: [ text, ' in ', count, ' s' ] } ),
            createButton( { label: 'Keep as it is', variant: 'flat', onClick: () => cancelSlowChange( id ) } )
        ]
    } );

    function show() {
        const change = getSlowChange( id );
        const hadFocus = element.contains( document.activeElement );
        element.hidden = !change;
        if ( change ) {
            text.textContent = describe( change.value );
            count.textContent = change.remaining;
        } else if ( hadFocus ) {
            returnFocus();
        }
    }

    watchSlowChanges( show, signal );
    show();
    return element;
}
