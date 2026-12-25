const { fc, protocolArbitrary, domainPrefixArbitrary, siteArbitrary, urlPathArbitrary } = require( '../helpers/generators' );
const { openBlockedPage } = require( '../helpers/blocked-page' );

describe( 'Blocked page contents', () => {
    it( 'should show the blocked address as text, and load or link to nothing on it', async () => {
        await fc.assert( fc.asyncProperty(
            protocolArbitrary, domainPrefixArbitrary, siteArbitrary, urlPathArbitrary,
            async ( protocol, prefix, site, path ) => {
                const address = `${protocol}${prefix}${site}/${path}`;
                await openBlockedPage( { search: `?url=${encodeURIComponent( address )}`, matches: [ site ] } );

                expect( document.querySelector( '.address' ).title ).toBe( address );
                const sources = [ ...document.querySelectorAll( '[src], [href], [action], [data]' ) ]
                    .flatMap( element => [ 'src', 'href', 'action', 'data' ].map( name => element.getAttribute( name ) ) )
                    .filter( Boolean );
                expect( sources ).toEqual( [ '../assets/icons/gauntlet-192.png', 'main.html#/blocking' ] );
            }
        ), { numRuns: 50 } );
    } );

    it( 'should never turn an address into markup', async () => {
        const address = 'https://reddit.com/?q=<img src=x onerror=alert(1)>';
        await openBlockedPage( { search: `?url=${encodeURIComponent( address )}` } );
        expect( document.querySelectorAll( 'img' ) ).toHaveLength( 1 );
        expect( document.querySelector( '.address' ).textContent ).toContain( '<img src=x' );
    } );
} );
