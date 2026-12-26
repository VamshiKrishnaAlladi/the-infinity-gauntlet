const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable]';

// tabindex="-1" only takes something out of the Tab order: a click still focuses it.
function getHiddenFocusable() {
    return [ ...document.querySelectorAll( FOCUSABLE ) ]
        .filter( element => element.closest( '[aria-hidden="true"]' ) )
        .map( element => element.outerHTML );
}

module.exports = { getHiddenFocusable };
