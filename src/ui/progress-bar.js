import { createElement } from './elements.js';

export function setProgress( bar, value ) {
    bar.setAttribute( 'aria-valuenow', String( value ) );
    bar.firstElementChild.style.width = `${100 * value / Number( bar.getAttribute( 'aria-valuemax' ) )}%`;
}

export function createProgressBar( { label, value, max } ) {
    const bar = createElement( 'div', {
        className: 'bar',
        attributes: { role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String( max ) },
        children: [ createElement( 'i' ) ]
    } );
    setProgress( bar, value );
    return bar;
}
