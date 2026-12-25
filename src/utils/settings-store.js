// Settings live in Chrome sync storage. Each tool owns its keys and says what a missing one means.
export async function readSettings( defaults ) {
    const stored = await chrome.storage.sync.get( Object.keys( defaults ) );
    return { ...defaults, ...stored };
}

export async function readSettingsWithPrefix( prefix ) {
    const stored = await chrome.storage.sync.get( null );
    return Object.fromEntries( Object.entries( stored ).filter( ( [ key ] ) => key.startsWith( prefix ) ) );
}

// A value of undefined removes the setting, so it follows its default again.
export async function saveSettings( changes ) {
    const names = Object.keys( changes );
    const removed = names.filter( name => changes[ name ] === undefined );
    const kept = names.filter( name => changes[ name ] !== undefined );
    if ( kept.length > 0 ) await chrome.storage.sync.set( Object.fromEntries( kept.map( name => [ name, changes[ name ] ] ) ) );
    if ( removed.length > 0 ) await chrome.storage.sync.remove( removed );
}

// Reports changes made anywhere: this page, the popup, or another computer.
export function watchStorage( { areas = [ 'sync' ], isRelevant = () => true, onChange, signal } ) {
    function handleChange( changes, areaName ) {
        if ( areas.includes( areaName ) && Object.keys( changes ).some( isRelevant ) ) onChange( changes );
    }

    chrome.storage.onChanged.addListener( handleChange );
    signal.addEventListener( 'abort', () => chrome.storage.onChanged.removeListener( handleChange ), { once: true } );
}
