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

    it( 'should load automatic dark mode on web pages', () => {
        expect( manifest.content_scripts ).toEqual( expect.arrayContaining( [
            expect.objectContaining( {
                matches: [ '<all_urls>' ],
                js: [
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
            js: [ 'src/youtube-settings.js', 'src/youtube-player.js' ],
            run_at: 'document_idle'
        } );
    } );
} );
