const fs = require( 'fs' );
const path = require( 'path' );

const BODY = fs.readFileSync( path.join( __dirname, '../../src/main.html' ), 'utf8' )
    .match( /<body>([\s\S]*)<\/body>/ )[ 1 ]
    .replace( /<script[\s\S]*<\/script>/, '' );

// Pages and hashchange need real macrotasks to finish.
const settle = async () => { for ( let turn = 0; turn < 6; turn++ ) await new Promise( resolve => setTimeout( resolve, 0 ) ); };

// An extension with working storage and a worker that answers like the real one.
function createExtension( { synced = {}, local = {}, allowances = [] } = {} ) {
    const listeners = new Set();
    const state = { synced, local, allowances, failures: {} };
    const emit = ( changes, areaName ) => { for ( const listener of [ ...listeners ] ) listener( changes, areaName ); };
    const pick = ( store, keys ) => ( keys === null
        ? { ...store }
        : Object.fromEntries( keys.filter( key => key in store ).map( key => [ key, store[ key ] ] ) ) );

    function write( store, areaName, changes ) {
        Object.assign( store, changes );
        emit( Object.fromEntries( Object.entries( changes ).map( ( [ key, newValue ] ) => [ key, { newValue } ] ) ), areaName );
    }

    chrome.storage.onChanged.addListener.mockImplementation( listener => listeners.add( listener ) );
    chrome.storage.onChanged.removeListener.mockImplementation( listener => listeners.delete( listener ) );
    chrome.storage.sync.get.mockImplementation( async keys => pick( synced, keys ) );
    chrome.storage.sync.set.mockImplementation( async changes => write( synced, 'sync', changes ) );
    chrome.storage.sync.remove.mockImplementation( async keys => {
        for ( const key of keys ) delete synced[ key ];
        emit( Object.fromEntries( keys.map( key => [ key, {} ] ) ), 'sync' );
    } );
    chrome.storage.local.get.mockImplementation( async keys => pick( local, keys ) );
    chrome.storage.local.set.mockImplementation( async changes => write( local, 'local', changes ) );
    chrome.storage.local.remove.mockImplementation( async key => {
        delete local[ key ];
        emit( { [ key ]: {} }, 'local' );
    } );
    chrome.runtime.sendMessage.mockImplementation( async ( { type, url, key } ) => {
        if ( state.failures[ type ] ) return { success: false, error: state.failures[ type ] };
        const urls = synced.blockedUrls || [];
        if ( type === 'getBlockedUrls' ) return { success: true, urls };
        if ( type === 'getAllowances' ) return { success: true, allowances: [ ...state.allowances ] };
        if ( type === 'addUrl' ) write( synced, 'sync', { blockedUrls: [ ...urls, url ] } );
        if ( type === 'removeUrl' ) write( synced, 'sync', { blockedUrls: urls.filter( entry => entry !== url ) } );
        if ( type === 'endBypass' ) {
            state.allowances = state.allowances.filter( allowance => allowance.key !== key );
            write( local, 'local', { allowedUntil: {} } );
        }
        return { success: true };
    } );
    return { state, emit, write };
}

module.exports = { BODY, createExtension, settle };
