const fs = require( 'fs' );
const path = require( 'path' );
const { createExtension } = require( './main-page' );

const BODY = fs.readFileSync( path.join( __dirname, '../../src/blocked.html' ), 'utf8' )
    .match( /<body>([\s\S]*)<\/body>/ )[ 1 ]
    .replace( /<script[\s\S]*<\/script>/, '' );

const settle = async () => { for ( let turn = 0; turn < 40; turn++ ) await Promise.resolve(); };

// `block` is what the worker says about the address. Change it and emit a storage change to move the page on.
async function openBlockedPage( { search, matches = [ 'reddit.com' ], block = {}, synced = {} } ) {
    const extension = createExtension( { synced } );
    const status = { success: true, isOn: true, matches, inForce: matches, bypass: null, undo: null, ...block };
    const answers = {
        getBlockingStatus: async () => ( { ...status } ),
        addBypass: async () => ( { success: true } ),
        goBack: async () => ( { success: true } )
    };
    const sent = [];
    chrome.runtime.sendMessage.mockImplementation( message => {
        sent.push( message );
        return answers[ message.type ]();
    } );
    chrome.tabs.getCurrent.mockResolvedValue( { id: 7 } );

    const openInPlace = jest.fn();
    document.body.innerHTML = BODY;
    history.replaceState( null, '', `/src/blocked.html${search}` );
    let page;
    jest.isolateModules( () => {
        jest.doMock( '../../src/utils/open-in-place', () => ( {
            ...jest.requireActual( '../../src/utils/open-in-place' ), openInPlace
        } ) );
        page = require( '../../src/blocked' );
    } );
    await page.ready;

    const change = async ( changes, areaName = 'sync' ) => {
        extension.emit( changes, areaName );
        await settle();
    };
    return { status, answers, sent, openInPlace, change };
}

module.exports = { openBlockedPage, settle };
