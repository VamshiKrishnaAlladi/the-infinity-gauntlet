const manifest = require( '../../manifest.json' );

describe( 'Extension Manifest', () => {
    it( 'should allow screenshot helpers to run in cross-origin iframes', () => {
        expect( manifest.permissions ).toEqual( expect.arrayContaining( [
            'scripting',
            'webNavigation'
        ] ) );
        expect( manifest.host_permissions ).toEqual( expect.arrayContaining( [
            '<all_urls>'
        ] ) );
    } );

} );
