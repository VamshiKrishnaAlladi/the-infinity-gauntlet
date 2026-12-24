const { getPageContext, getSiteInitial } = require( '../../src/utils/page-context' );

describe( 'Page context', () => {
    it( 'should describe a website by its site name', async () => {
        await expect( getPageContext( { id: 3, url: 'https://www.reddit.com/r/all', title: 'All' } ) ).resolves.toEqual( {
            kind: 'site',
            tabId: 3,
            title: 'All',
            url: 'https://www.reddit.com/r/all',
            site: 'reddit.com',
            hostname: 'www.reddit.com'
        } );
    } );

    it( 'should describe the site behind the blocked page', async () => {
        const url = `chrome-extension://test/src/blocked.html?url=${encodeURIComponent( 'https://reddit.com/r/all?a=1' )}`;
        await expect( getPageContext( { id: 3, url } ) ).resolves.toEqual( expect.objectContaining( {
            kind: 'blocked', site: 'reddit.com', url: 'https://reddit.com/r/all?a=1', title: 'Blocked page'
        } ) );
    } );

    it.each( [
        'chrome://extensions/',
        'brave://settings/',
        'about:blank',
        'chrome-extension://test/src/settings.html',
        'chrome-extension://test/src/blocked.html',
        'https://chromewebstore.google.com/detail/x',
        undefined
    ] )( 'should treat %s as a browser page', async url => {
        await expect( getPageContext( { id: 3, url } ) ).resolves.toEqual( { kind: 'browser' } );
    } );

    it( 'should treat local files as pages only when the user allowed it', async () => {
        const tab = { id: 3, url: 'file:///tmp/notes.html', title: 'Notes' };
        chrome.extension.isAllowedFileSchemeAccess.mockResolvedValueOnce( false ).mockResolvedValueOnce( true );

        await expect( getPageContext( tab ) ).resolves.toEqual( { kind: 'browser' } );
        await expect( getPageContext( tab ) ).resolves.toEqual( expect.objectContaining( { kind: 'file', title: 'Notes' } ) );
    } );

    it.each( [
        [ 'en.wikipedia.org', 'W' ],
        [ 'youtube.com', 'Y' ],
        [ 'news.bbc.co.uk', 'B' ],
        [ 't.co', 'T' ],
        [ 'com.au', 'C' ],
        [ 'localhost', 'L' ],
        [ '192.168.1.1', '1' ],
        [ '[::1]', ':' ]
    ] )( 'should mark %s with %s', ( hostname, initial ) => {
        expect( getSiteInitial( hostname ) ).toBe( initial );
    } );
} );
