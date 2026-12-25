/** @jest-environment-options {"url":"https://www.youtube.com/"} */

const { readFileSync } = require( 'node:fs' );
const { join } = require( 'node:path' );
const manifest = require( '../../manifest.json' );
require( '../../src/youtube-settings' );

// jsdom can't read :not(:has()) together with another :has(), so an attribute stands in for an opened Shorts tab.
const OPENED_TAB = ':not(:has(${shortsTab}[aria-selected="true"]))';
const source = readFileSync( join( __dirname, '../../src/youtube-shorts.js' ), 'utf8' ).replace( OPENED_TAB, ':not([test-opened-shorts])' );

const short = '<ytd-rich-item-renderer id="short"><a href="/shorts/example">Short</a></ytd-rich-item-renderer>';
const video = '<ytd-rich-item-renderer id="video"><a href="/watch?v=example">Video</a></ytd-rich-item-renderer>';
const browse = ( subtype, content ) => `<ytd-browse page-subtype="${subtype}"><ytd-rich-grid-renderer>${content}</ytd-rich-grid-renderer></ytd-browse>`;
const home = content => browse( 'home', content );

describe( 'YouTube Shorts hiding', () => {
    let changeSetting;
    const isHidden = selector => window.getComputedStyle( document.querySelector( selector ) ).display === 'none';

    async function loadScript( settings = {} ) {
        chrome.storage.sync.get.mockResolvedValue( settings );
        window.eval( source );
        await Promise.resolve();
        await Promise.resolve();
        const listeners = chrome.storage.onChanged.addListener.mock.calls.slice( -2 ).map( ( [ listener ] ) => listener );
        changeSetting = ( newValue, key = 'youtubeHideShorts' ) => listeners.forEach( listener => listener( { [ key ]: { newValue } }, 'sync' ) );
    }

    afterEach( () => {
        changeSetting( false );
        changeSetting( false, 'youtubeHideShortsElsewhere' );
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

    it( 'leaves other pages alone by default', async () => {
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

    describe( 'everywhere else', () => {
        const ELSEWHERE = { youtubeHideShortsElsewhere: true };
        const lockup = '<ytm-shorts-lockup-view-model-v2><ytm-shorts-lockup-view-model><a href="/shorts/one"></a></ytm-shorts-lockup-view-model></ytm-shorts-lockup-view-model-v2>';
        const row = ( id, link ) => `<ytd-video-renderer id="${id}"><a id="thumbnail" href="${link}"></a></ytd-video-renderer>`;
        const tabs = selected => [ 'Home', 'Shorts' ]
            .map( name => `<yt-tab-shape id="tab-${name}" tab-title="${name}" aria-selected="${name === selected}">${name}</yt-tab-shape>` ).join( '' );
        const expectHidden = ( ids, wanted ) => ids.forEach( id => expect( [ id, isHidden( `#${id}` ) ] ).toEqual( [ id, wanted ] ) );

        it( 'hides Shorts in search, but not videos', async () => {
            await loadScript( ELSEWHERE );
            document.body.innerHTML = `<ytd-search><ytd-item-section-renderer id="results"><div id="contents">
                <grid-shelf-view-model id="shelf">${lockup}</grid-shelf-view-model>
                <grid-shelf-view-model id="other-shelf"><a href="/watch?v=1"></a></grid-shelf-view-model>
                <ytd-reel-shelf-renderer id="old-shelf"></ytd-reel-shelf-renderer>
                ${row( 'short', '/shorts/two' )}${row( 'video', '/watch?v=2' )}
            </div></ytd-item-section-renderer></ytd-search>`;
            expectHidden( [ 'shelf', 'old-shelf', 'short' ], true );
            expectHidden( [ 'results', 'other-shelf', 'video' ], false );
        } );

        it( 'hides them on channels and beside a video, with the section that only held Shorts', async () => {
            await loadScript( ELSEWHERE );
            const section = ( id, content ) => `<ytd-item-section-renderer id="${id}"><div id="contents">${content}</div></ytd-item-section-renderer>`;
            document.body.innerHTML = `
                <ytd-browse page-subtype="channels">${tabs( 'Home' )}
                    ${section( 'reels', '<ytd-reel-shelf-renderer></ytd-reel-shelf-renderer>' )}
                    <ytd-shelf-renderer id="playlist">${lockup}</ytd-shelf-renderer>
                    <ytd-shelf-renderer id="mixed"><span id="one-short">${lockup}</span><a href="/watch?v=3"></a></ytd-shelf-renderer>
                </ytd-browse>
                <ytd-watch-flexy>
                    <ytd-reel-shelf-renderer id="beside"></ytd-reel-shelf-renderer>
                    <yt-lockup-view-model id="next"><a href="/watch?v=4"></a></yt-lockup-view-model>
                </ytd-watch-flexy>`;
            expectHidden( [ 'reels', 'playlist', 'beside', 'tab-Shorts' ], true );
            expectHidden( [ 'mixed', 'next', 'tab-Home' ], false );
            expect( isHidden( '#one-short > *' ) ).toBe( true );
        } );

        it( 'keeps a Shorts tab that someone opened', async () => {
            expect( source ).toContain( 'test-opened-shorts' );
            await loadScript( ELSEWHERE );
            document.body.innerHTML = `<ytd-browse page-subtype="channels" test-opened-shorts>${tabs( 'Shorts' )}<ytd-rich-grid-renderer>${short}</ytd-rich-grid-renderer></ytd-browse>`;
            expectHidden( [ 'tab-Shorts', 'short' ], false );
        } );

        it( 'takes Shorts out of both left menus', async () => {
            await loadScript( ELSEWHERE );
            document.body.innerHTML = `
                <ytd-guide-entry-renderer id="wide"><a title="Shorts"></a></ytd-guide-entry-renderer>
                <ytd-guide-entry-renderer id="wide-home"><a title="Home"></a></ytd-guide-entry-renderer>
                <ytd-mini-guide-entry-renderer id="narrow"><a href="/shorts/"></a></ytd-mini-guide-entry-renderer>`;
            expectHidden( [ 'wide', 'narrow' ], true );
            expectHidden( [ 'wide-home' ], false );
        } );

        it( 'is separate from the Home switch', async () => {
            await loadScript( { ...ELSEWHERE, youtubeHideShorts: false } );
            document.body.innerHTML = home( short ) + browse( 'hashtag-landing-page', short.replace( 'id="short"', 'id="tagged"' ) );
            expectHidden( [ 'short' ], false );
            expectHidden( [ 'tagged' ], true );
            changeSetting( false, 'youtubeHideShortsElsewhere' );
            expectHidden( [ 'tagged' ], false );
        } );
    } );
} );
