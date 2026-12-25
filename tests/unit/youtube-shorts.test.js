/** @jest-environment-options {"url":"https://www.youtube.com/"} */

const { readFileSync } = require( 'node:fs' );
const { join } = require( 'node:path' );
const manifest = require( '../../manifest.json' );
require( '../../src/youtube-settings' );
const source = readFileSync( join( __dirname, '../../src/youtube-shorts.js' ), 'utf8' );

const short = '<ytd-rich-item-renderer id="short"><a href="/shorts/example">Short</a></ytd-rich-item-renderer>';
const video = '<ytd-rich-item-renderer id="video"><a href="/watch?v=example">Video</a></ytd-rich-item-renderer>';
const browse = ( subtype, content ) => `<ytd-browse page-subtype="${subtype}"><ytd-rich-grid-renderer>${content}</ytd-rich-grid-renderer></ytd-browse>`;
const home = content => browse( 'home', content );

describe( 'YouTube homepage Shorts hiding', () => {
    let changeSetting;
    const isHidden = selector => window.getComputedStyle( document.querySelector( selector ) ).display === 'none';

    async function loadScript( settings = {} ) {
        chrome.storage.sync.get.mockResolvedValue( settings );
        window.eval( source );
        await Promise.resolve();
        await Promise.resolve();
        const [ listener ] = chrome.storage.onChanged.addListener.mock.lastCall;
        changeSetting = newValue => listener( { youtubeHideShorts: { newValue } }, 'sync' );
    }

    afterEach( () => {
        changeSetting( false );
        document.body.replaceChildren();
    } );

    it( 'registers a YouTube content script that can run before the feed exists', async () => {
        await loadScript();
        expect( manifest.content_scripts ).toContainEqual( {
            matches: [ 'https://www.youtube.com/*' ],
            js: [ 'src/utils/tool-state.js', 'src/youtube-settings.js', 'src/youtube-shorts.js' ],
            run_at: 'document_start'
        } );
    } );

    it( 'hides whole Shorts sections and standalone Shorts cards in the Home grid by default', async () => {
        await loadScript();
        document.body.innerHTML = `
            <a id="shorts-guide" href="/shorts">Shorts</a>
            ${home( `
                <ytd-rich-section-renderer id="marked-section">
                    <ytd-rich-shelf-renderer is-shorts></ytd-rich-shelf-renderer>
                </ytd-rich-section-renderer>
                <ytd-rich-section-renderer id="unmarked-section">
                    <ytd-rich-shelf-renderer><ytm-shorts-lockup-view-model-v2></ytm-shorts-lockup-view-model-v2></ytd-rich-shelf-renderer>
                </ytd-rich-section-renderer>
                <ytd-rich-section-renderer id="menu-section">
                    <ytd-rich-shelf-renderer><button aria-label="Shorts - More actions"></button></ytd-rich-shelf-renderer>
                </ytd-rich-section-renderer>
                <ytd-rich-section-renderer id="other-section">
                    <ytd-rich-shelf-renderer>${video.replace( 'id="video"', 'id="shelf-video"' )}</ytd-rich-shelf-renderer>
                </ytd-rich-section-renderer>
                <ytd-reel-shelf-renderer></ytd-reel-shelf-renderer>
                ${short}${video}
            ` )}
        `;

        for ( const selector of [ '#marked-section', '#unmarked-section', '#menu-section', 'ytd-reel-shelf-renderer', '#short' ] ) {
            expect( [ selector, isHidden( selector ) ] ).toEqual( [ selector, true ] );
        }
        for ( const selector of [ '#other-section', '#shelf-video', '#video', '#shorts-guide' ] ) {
            expect( [ selector, isHidden( selector ) ] ).toEqual( [ selector, false ] );
        }
    } );

    it( 'follows cards whose links change after they are rendered', async () => {
        await loadScript();
        document.body.innerHTML = home( video );
        expect( isHidden( '#video' ) ).toBe( false );

        document.querySelector( '#video a' ).setAttribute( 'href', '/shorts/late' );
        expect( isHidden( '#video' ) ).toBe( true );

        document.querySelector( '#video a' ).setAttribute( 'href', '/watch?v=reused' );
        expect( isHidden( '#video' ) ).toBe( false );
    } );

    it( 'leaves other pages alone', async () => {
        await loadScript();
        document.body.innerHTML = browse( 'subscriptions', short );
        expect( isHidden( '#short' ) ).toBe( false );
    } );

    it( 'brings Shorts back when switched off and hides them again when switched on', async () => {
        await loadScript();
        document.body.innerHTML = home( short + video );

        changeSetting( false );
        expect( isHidden( '#short' ) ).toBe( false );

        changeSetting( true );
        expect( isHidden( '#short' ) ).toBe( true );
        expect( isHidden( '#video' ) ).toBe( false );
    } );

    it( 'shows Shorts on load when it was switched off', async () => {
        await loadScript( { youtubeHideShorts: false } );
        document.body.innerHTML = home( short );
        expect( isHidden( '#short' ) ).toBe( false );
    } );
} );
