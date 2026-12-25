export function isWebAddress( address ) {
    return URL.canParse( address ) && [ 'http:', 'https:' ].includes( new URL( address ).protocol );
}

// Takes this page's place in the tab's history, so Back never returns to it. Only a tab update may open a file.
export async function openInPlace( address ) {
    if ( isWebAddress( address ) ) {
        location.replace( address );
        return;
    }
    const { id } = await chrome.tabs.getCurrent();
    await chrome.tabs.update( id, { url: address } );
}
