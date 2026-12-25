const fs = require( 'fs' );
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

    it( 'should ask for only the permissions that were agreed', () => {
        expect( manifest.permissions ).toEqual( [
            'storage', 'alarms', 'webNavigation', 'tabs', 'activeTab', 'scripting', 'downloads', 'offscreen'
        ] );
    } );

    it( 'should point to icon files that exist', () => {
        const paths = [ ...Object.values( manifest.icons ), ...Object.values( manifest.action.default_icon ) ];
        for ( const path of paths ) expect( fs.existsSync( `${__dirname}/../../${path}` ) ).toBe( true );
    } );

    it( 'should load automatic dark mode on web pages', () => {
        expect( manifest.content_scripts ).toEqual( expect.arrayContaining( [
            expect.objectContaining( {
                matches: [ '<all_urls>' ],
                js: [
                    'src/utils/tool-state.js',
                    'src/dark-mode.js',
                    'src/dark-mode-content.js'
                ],
                run_at: 'document_start'
            } )
        ] ) );
    } );
    it( 'should load the mini player only on YouTube and YouTube Music', () => {
        const entry = manifest.content_scripts.find( script =>
            script.js.includes( 'src/youtube-player.js' )
        );
        expect( entry ).toEqual( {
            matches: [ 'https://www.youtube.com/*', 'https://music.youtube.com/*' ],
            js: [ 'src/utils/tool-state.js', 'src/youtube-settings.js', 'src/youtube-player.js' ],
            run_at: 'document_idle'
        } );
    } );
} );
