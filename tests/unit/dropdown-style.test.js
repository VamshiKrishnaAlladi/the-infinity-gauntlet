const fs = require( 'fs' );
const path = require( 'path' );

const SRC = path.join( __dirname, '../../src' );
const read = file => fs.readFileSync( path.join( SRC, file ), 'utf8' );

function listFiles( directory ) {
    return fs.readdirSync( path.join( SRC, directory ), { withFileTypes: true } ).flatMap( entry => {
        const relative = path.join( directory, entry.name );
        return entry.isDirectory() ? listFiles( relative ) : [ relative ];
    } );
}

function getRule( css, selector ) {
    const start = css.indexOf( `\n${selector} {` );
    return start === -1 ? '' : css.slice( start, css.indexOf( '\n}', start ) );
}

describe( 'Dropdown style', () => {
    const components = read( 'ui/components.css' );
    const rule = getRule( components, 'select.field' );

    it( 'should give every native dropdown the shared field style', () => {
        const files = listFiles( '.' ).filter( file => /\.(js|html)$/.test( file ) );
        const selects = files.flatMap( file => [
            ...read( file ).matchAll( /<select\b[^>]*>|createElement\(\s*'select'[\s\S]*?\}\s*\)/g )
        ].map( ( [ code ] ) => [ file, code ] ) );
        expect( selects.length ).toBeGreaterThan( 0 );
        for ( const [ file, code ] of selects ) {
            expect( [ file, /\bclass(Name)?\s*[:=]\s*['"][^'"]*\bfield\b/.test( code ) ] ).toEqual( [ file, true ] );
        }
    } );

    it( 'should load the shared style on every page of the extension', () => {
        // The stitcher is an offscreen document that nobody sees.
        for ( const page of listFiles( '.' ).filter( file => file.endsWith( '.html' ) && !file.includes( 'stitcher' ) ) ) {
            expect( [ page, read( page ).includes( 'ui/components.css' ) ] ).toEqual( [ page, true ] );
        }
    } );

    it( 'should replace the browser arrow with a divided chevron, with room for it', () => {
        expect( rule ).toContain( 'appearance: none;' );
        expect( rule ).toContain( 'padding-right: 42px;' );
        expect( rule ).toContain( 'linear-gradient(var(--line), var(--line))' );
        expect( rule ).toContain( 'background-position: right 6px center, right 30px center;' );
    } );

    it( 'should draw the same chevron as the Redact style button, in the text colour', () => {
        const chevron = decodeURIComponent( rule.match( /url\("data:image\/svg\+xml,([^"]+)"\)/ )[ 1 ] );
        const down = read( 'ui/elements.js' ).match( /down: '(<path[^']+>)'/ )[ 1 ];
        const textColour = read( 'ui/tokens.css' ).match( /--text: (#[0-9a-f]+);/ )[ 1 ];
        expect( chevron ).toContain( down.replace( /"/g, '\'' ) );
        expect( chevron ).toContain( `stroke='${textColour}'` );
        expect( chevron ).toContain( 'stroke-width=\'1.8\'' );
    } );
} );
