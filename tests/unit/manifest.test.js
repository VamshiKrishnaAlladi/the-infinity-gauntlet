const fs = require( 'fs' );
const manifest = require( '../../manifest.json' );
const { TOOLS } = require( '../../src/tools/registry' );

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

    it( 'should run exactly the website scripts that the tools list, and only files that exist', () => {
        const byName = ( a, b ) => JSON.stringify( a ).localeCompare( JSON.stringify( b ) );
        const listed = TOOLS.flatMap( tool => tool.contentScripts || [] );
        const loaded = manifest.content_scripts.map( ( { matches, js } ) => ( { matches, js } ) );
        expect( loaded.sort( byName ) ).toEqual( listed.sort( byName ) );
        for ( const file of listed.flatMap( script => script.js ) ) {
            expect( fs.existsSync( `${__dirname}/../../${file}` ) ).toBe( true );
        }
    } );

    it( 'should use the main page as the options page', () => {
        expect( manifest.options_ui ).toEqual( { page: 'src/main.html', open_in_tab: true } );
        expect( fs.existsSync( `${__dirname}/../../${manifest.options_ui.page}` ) ).toBe( true );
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
    it( 'should load the mini player only on YouTube, YouTube Music, LinkedIn Learning and learn.cantrill.io', () => {
        const entries = manifest.content_scripts.filter( script => script.js.includes( 'src/mini-player.js' ) );
        const shared = [ 'src/utils/tool-state.js', 'src/youtube-settings.js', 'src/mini-player.js' ];
        expect( entries ).toEqual( [
            {
                matches: [ 'https://www.youtube.com/*', 'https://music.youtube.com/*' ],
                js: [ ...shared, 'src/youtube-player.js' ],
                run_at: 'document_idle'
            },
            {
                matches: [ 'https://www.linkedin.com/learning/*' ],
                js: [ ...shared, 'src/caption-menu.js', 'src/linkedin-player.js' ],
                run_at: 'document_idle'
            },
            {
                matches: [ 'https://learn.cantrill.io/*' ],
                js: [ ...shared, 'src/cantrill-player.js' ],
                run_at: 'document_idle'
            },
            {
                matches: [ 'https://player.hotmart.com/embed/*' ],
                js: [ ...shared, 'src/caption-menu.js', 'src/hotmart-player.js' ],
                all_frames: true,
                run_at: 'document_idle'
            }
        ] );
    } );
} );
