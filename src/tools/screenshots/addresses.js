export function getEditorAddress( id ) {
    return chrome.runtime.getURL( `src/screenshot-review.html?id=${encodeURIComponent( id )}` );
}

export function getLibraryAddress() {
    return chrome.runtime.getURL( 'src/main.html#/screenshots' );
}
