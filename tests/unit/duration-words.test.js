const fs = require( 'fs' );
const path = require( 'path' );

const SRC = path.join( __dirname, '../../src' );

function listScripts( directory ) {
    return fs.readdirSync( directory, { withFileTypes: true } ).flatMap( entry => {
        const full = path.join( directory, entry.name );
        if ( entry.isDirectory() ) return listScripts( full );
        return entry.name.endsWith( '.js' ) ? [ full ] : [];
    } );
}

// A number, or a value put into a template, followed by a unit spelt by hand: "5 min", "${seconds} s", "2h".
const HAND_WRITTEN_UNIT = /(?:\d|#)\s?(?:h|m|s|min|hr|sec|mins|hrs|secs)\b(?![-(])/;
const LITERAL = /'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"/g;

// The toolbar badge has room for about four characters, so a count under a minute stays "45s" there.
const ALLOWED = [ [ 'service-worker.js', '`#s`' ] ];

// What a literal says once escapes and template values are filled in. Styles and markup are left out.
function readText( literal ) {
    const text = literal.slice( 1, -1 )
        .replace( /\\u[0-9a-fA-F]{4}/g, '\u2019' )
        .replace( /\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '#' );
    return /[;{<]/.test( text ) ? null : text;
}

function findHandWrittenUnits() {
    return listScripts( SRC ).flatMap( file => {
        const source = fs.readFileSync( file, 'utf8' ).replace( /\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '' );
        const name = path.relative( SRC, file );
        return ( source.match( LITERAL ) || [] )
            .filter( literal => HAND_WRITTEN_UNIT.test( readText( literal ) ?? '' ) )
            .map( literal => [ name, `${literal[ 0 ]}${readText( literal )}${literal[ 0 ]}` ] );
    } ).filter( found => !ALLOWED.some( allowed => allowed[ 0 ] === found[ 0 ] && allowed[ 1 ] === found[ 1 ] ) );
}

describe( 'Durations in words', () => {
    it( 'should come only from the shared formatter, never a unit written beside a number by hand', () => {
        expect( findHandWrittenUnits() ).toEqual( [] );
    } );

    it( 'should catch the forms it is meant to catch', () => {
        const check = text => HAND_WRITTEN_UNIT.test( text );
        expect( [ '5 min', '# s wait', 'Holds 2h', '10 secs', '1 hr' ].map( check ) ).toEqual( [ true, true, true, true, true ] );
        expect( [ 'Chrome\u2019s page', 'Sites on the list', '12px', 'min(360px, 100%)' ].map( check ) ).toEqual( [ false, false, false, false ] );
    } );
} );
