import { createButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';

// A question under a form with one button per answer. It goes away when an answer is picked, or when
// `hide` is called because the form changed.
export function createChoicePrompt( label ) {
    const element = createElement( 'div', { className: 'pending prompt', attributes: { role: 'group', 'aria-label': label } } );
    element.hidden = true;

    function hide() {
        element.hidden = true;
        element.replaceChildren();
    }

    function ask( text, choices ) {
        const buttons = choices.map( ( { label: choiceLabel, isPrimary, onSelect } ) => createButton( {
            label: choiceLabel,
            variant: isPrimary ? 'primary' : '',
            onClick() {
                hide();
                onSelect();
            }
        } ) );
        element.replaceChildren(
            createElement( 'p', { className: 'grow', children: [ text ] } ),
            createElement( 'div', { className: 'actions', children: buttons } )
        );
        element.hidden = false;
        buttons[ 0 ].focus();
    }

    return { element, ask, hide };
}
