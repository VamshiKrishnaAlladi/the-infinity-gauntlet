const { fc, uniqueBlockedListArbitrary } = require( '../helpers/generators' );
const { createExtension } = require( '../helpers/main-page' );
const { mountPage } = require( '../../src/tools/blocking/page' );

describe( 'Blocking page list', () => {
    it( 'should show every entry with its own remove button', async () => {
        await fc.assert( fc.asyncProperty( uniqueBlockedListArbitrary(), async blockedUrls => {
            createExtension( { synced: { blockedUrls } } );
            const controller = new AbortController();
            const container = document.createElement( 'div' );
            await mountPage( container, { signal: controller.signal, announce() { } } );

            const rows = [ ...container.querySelectorAll( 'ul > li[data-key]' ) ];
            expect( rows.map( row => row.dataset.key ).reverse() ).toEqual( blockedUrls );
            for ( const row of rows ) expect( row.querySelectorAll( 'button[aria-label^="Remove "]' ) ).toHaveLength( 1 );
            controller.abort();
        } ), { numRuns: 100 } );
    } );
} );
