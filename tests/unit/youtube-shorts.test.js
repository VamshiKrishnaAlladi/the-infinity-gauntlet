/** @jest-environment-options {"url":"https://www.youtube.com/"} */

const { readFileSync } = require( 'node:fs' );
const { join } = require( 'node:path' );
const manifest = require( '../../manifest.json' );
const source = readFileSync( join( __dirname, '../../src/youtube-shorts.js' ), 'utf8' );

const short = '<ytd-rich-item-renderer id="short"><a href="/shorts/example">Short</a></ytd-rich-item-renderer>';
const video = '<ytd-rich-item-renderer id="video"><a href="/watch?v=example">Video</a></ytd-rich-item-renderer>';
const home = content => `<ytd-browse page-subtype="home"><ytd-rich-grid-renderer>${content}</ytd-rich-grid-renderer></ytd-browse>`;

describe( 'YouTube homepage Shorts removal', () => {
    beforeAll( () => window.eval( source ) );

    async function flushRemoval() {
        // The mutation observer queues the removal on the next animation frame.
        await Promise.resolve();
        await new Promise( resolve => window.requestAnimationFrame( resolve ) );
    }

    afterEach( () => {
        document.body.replaceChildren();
        window.history.replaceState( null, '', '/' );
    } );

    it( 'registers a YouTube content script that can run before the feed exists', () => {
        expect( manifest.content_scripts ).toContainEqual( {
            matches: [ 'https://www.youtube.com/*' ],
            js: [ 'src/youtube-shorts.js' ],
            run_at: 'document_start'
        } );
    } );

    it( 'removes whole Shorts sections and standalone Shorts cards from the Home grid', async () => {
        document.body.innerHTML = `
            <a id="shorts-guide" href="/shorts">Shorts</a>
            ${home( `
                <ytd-rich-section-renderer>
                    <ytd-rich-shelf-renderer is-shorts></ytd-rich-shelf-renderer>
                </ytd-rich-section-renderer>
                <ytd-rich-section-renderer>
                    <ytd-rich-shelf-renderer><ytm-shorts-lockup-view-model-v2></ytm-shorts-lockup-view-model-v2></ytd-rich-shelf-renderer>
                </ytd-rich-section-renderer>
                <ytd-reel-shelf-renderer></ytd-reel-shelf-renderer>
                ${short}${video}
            ` )}
        `;
        await flushRemoval();

        expect( document.querySelector( 'ytd-rich-section-renderer, ytd-reel-shelf-renderer, #short' ) ).toBeNull();
        expect( document.querySelector( '#video' ) ).not.toBeNull();
        expect( document.querySelector( '#shorts-guide' ) ).not.toBeNull();
    } );

    it( 'removes late-rendered cards and cards whose links are populated later', async () => {
        document.body.innerHTML = home( short + video );
        await flushRemoval();
        expect( document.querySelector( '#short' ) ).toBeNull();

        document.querySelector( '#video a' ).href = '/shorts/late';
        await flushRemoval();
        expect( document.querySelector( '#video' ) ).toBeNull();
    } );

    it( 'leaves other routes and their results alone and cleans the reused grid on return Home', async () => {
        window.history.replaceState( null, '', '/feed/subscriptions' );
        document.body.innerHTML = home( short ) + `
            <ytd-browse page-subtype="subscriptions">
                <ytd-rich-grid-renderer>${short.replace( 'id="short"', 'id="subscription-short"' )}</ytd-rich-grid-renderer>
            </ytd-browse>
        `;
        await flushRemoval();
        expect( document.querySelector( '#short' ) ).not.toBeNull();

        window.history.pushState( null, '', '/' );
        document.dispatchEvent( new window.Event( 'yt-navigate-finish' ) );
        await flushRemoval();
        expect( document.querySelector( '#short' ) ).toBeNull();
        expect( document.querySelector( '#subscription-short' ) ).not.toBeNull();
    } );
} );
