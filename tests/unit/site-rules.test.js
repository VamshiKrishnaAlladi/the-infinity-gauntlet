const {
    matchesEntry,
    matchesHostname,
    toSiteEntry,
    toPageUrl,
    toPageEntry,
    getEntryLabel,
    hasScheme,
    getEntryScope,
    getEntryHostname,
    overlapsHostname
} = require( '../../src/utils/site-rules' );

describe( 'Site Rules', () => {
    describe( 'matchesEntry for sites', () => {
        it.each( [
            [ 'https://x.com', 'x.com' ],
            [ 'https://x.com/home?tab=1#top', 'x.com' ],
            [ 'http://x.com/', 'x.com' ],
            [ 'https://mobile.x.com/home', 'x.com' ],
            [ 'https://x.com./home', 'x.com' ],
            [ 'https://user@x.com/home', 'x.com' ],
            [ 'https://x.com:8443/', 'x.com' ],
            [ 'https://www.x.com/', '*.x.com' ],
            [ 'http://localhost:3000/app', 'localhost:3000' ],
            [ 'https://münchen.example/', 'münchen.example' ]
        ] )( 'should block %s with entry %s', ( url, entry ) => {
            expect( matchesEntry( url, entry ) ).toBe( true );
        } );

        it.each( [
            [ 'https://foox.com/', 'x.com' ],
            [ 'https://x.com.evil.example/', 'x.com' ],
            [ 'https://x.com@evil.example/', 'x.com' ],
            [ 'https://www.google.com/search?q=x.com', 'x.com' ],
            [ 'https://news.example/x.com/story', 'x.com' ],
            [ 'https://news.example/#x.com', 'x.com' ],
            [ 'https://x.com/', 'mobile.x.com' ],
            [ 'http://localhost:4000/app', 'localhost:3000' ]
        ] )( 'should not block %s with entry %s', ( url, entry ) => {
            expect( matchesEntry( url, entry ) ).toBe( false );
        } );
    } );

    describe( 'matchesEntry for entries saved before page rules existed', () => {
        it.each( [
            [ 'https://www.youtube.com/watch?v=1', 'https://www.youtube.com/' ],
            [ 'https://site.example/post/1', 'https://site.example/post/1' ],
            [ 'https://site.example/post/1/comments', 'https://site.example/post/1' ],
            [ 'https://site.example/post/1?ref=a', 'https://site.example/post/1' ],
            [ 'https://site.example/post/1', 'http://site.example/post/1' ],
            [ 'https://www.youtube.com/watch?v=abc&t=10', 'https://www.youtube.com/watch?v=abc' ],
            [ 'https://www.youtube.com/watch?t=10&v=abc', 'youtube.com/watch?v=abc' ],
            [ 'https://www.youtube.com/watch?v=abc', 'youtube.com/watch?v=' ],
            [ 'https://www.youtube.com/shorts/abc', 'youtube.com/shorts/' ],
            [ 'https://app.example/#/inbox/3', 'https://app.example/#/inbox' ],
            [ 'https://www.youtube.com/', 'YouTube' ],
            [ 'https://www.google.co.uk/', 'google.' ],
            [ 'https://site.ru/', '.ru' ],
            [ 'https://www.reddit.com/r/all', 'r/all' ],
            [ 'https://www.youtube.com/shorts/abc', '/shorts' ],
            [ 'https://www.youtube.com/watch?v=abc', 'watch?v=abc' ],
            [ 'file:///tmp/notes/a.html', 'file:///tmp/notes' ]
        ] )( 'should still block %s with entry %s', ( url, entry ) => {
            expect( matchesEntry( url, entry ) ).toBe( true );
        } );

        it.each( [
            [ 'https://site.example/post/12', 'https://site.example/post/1' ],
            [ 'https://www.youtube.com/watch?v=xyz', 'https://www.youtube.com/watch?v=abc' ],
            [ 'https://www.youtube.com/watch', 'https://www.youtube.com/watch?v=abc' ],
            [ 'https://app.example/#/sent', 'https://app.example/#/inbox' ],
            [ 'https://www.google.com/search?q=youtube', 'youtube' ],
            [ 'https://rust.example/', '.ru' ],
            [ 'https://tmp.example/notes', 'file:///tmp/notes' ]
        ] )( 'should not block %s with entry %s', ( url, entry ) => {
            expect( matchesEntry( url, entry ) ).toBe( false );
        } );
    } );

    describe( 'matchesEntry for single pages', () => {
        it.each( [
            [ 'https://site.example/', 'page:https://site.example/' ],
            [ 'https://site.example/post/1/', 'page:https://site.example/post/1' ],
            [ 'https://site.example/post/1#comments', 'page:https://site.example/post/1' ],
            [ 'https://site.example/post/1?utm_source=a', 'page:https://site.example/post/1' ],
            [ 'https://site.example/watch?t=5&v=abc', 'page:https://site.example/watch?v=abc' ],
            [ 'https://app.example/#/inbox', 'page:https://app.example/#/inbox' ]
        ] )( 'should block %s with entry %s', ( url, entry ) => {
            expect( matchesEntry( url, entry ) ).toBe( true );
        } );

        it.each( [
            [ 'https://site.example/about', 'page:https://site.example/' ],
            [ 'https://site.example/post/1/comments', 'page:https://site.example/post/1' ],
            [ 'https://sub.site.example/post/1', 'page:https://site.example/post/1' ],
            [ 'https://site.example/watch?v=xyz', 'page:https://site.example/watch?v=abc' ],
            [ 'https://app.example/#/inbox/3', 'page:https://app.example/#/inbox' ]
        ] )( 'should not block %s with entry %s', ( url, entry ) => {
            expect( matchesEntry( url, entry ) ).toBe( false );
        } );
    } );

    it( 'should not match a target that is not a URL', () => {
        expect( matchesEntry( 'not a url', 'x.com' ) ).toBe( false );
    } );

    it( 'should match hostnames and their subdomains only', () => {
        expect( matchesHostname( 'x.com', 'x.com' ) ).toBe( true );
        expect( matchesHostname( 'm.x.com', 'x.com' ) ).toBe( true );
        expect( matchesHostname( 'foox.com', 'x.com' ) ).toBe( false );
        expect( matchesHostname( 'x.com', '' ) ).toBe( false );
    } );

    it.each( [
        [ 'https://www.youtube.com/watch?v=1', 'youtube.com' ],
        [ 'https://old.reddit.com/r/all', 'old.reddit.com' ],
        [ 'http://localhost:3000/app', 'localhost:3000' ],
        [ 'https://www.com/', 'www.com' ],
        [ 'file:///tmp/a.html', 'file:///tmp/a.html' ]
    ] )( 'should turn %s into the site entry %s', ( url, entry ) => {
        expect( toSiteEntry( url ) ).toBe( entry );
    } );

    it( 'should build page addresses without in-page anchors', () => {
        expect( toPageUrl( 'https://site.example/post#comments' ) ).toBe( 'https://site.example/post' );
        expect( toPageUrl( 'https://app.example/#/inbox' ) ).toBe( 'https://app.example/#/inbox' );
        expect( toPageUrl( 'not a url' ) ).toBeNull();
        expect( toPageEntry( 'site.example/post' ) ).toBe( 'page:http://site.example/post' );
        expect( toPageEntry( 'not a url' ) ).toBeNull();
    } );

    it.each( [
        [ 'reddit.com', 'site' ],
        [ 'https://www.reddit.com/', 'site' ],
        [ '*.reddit.com', 'site' ],
        [ 'localhost:3000', 'site' ],
        [ 'reddit', 'site' ],
        [ 'reddit.com/r/all', 'section' ],
        [ 'youtube.com/watch?v=1', 'section' ],
        [ '/shorts/', 'section' ],
        [ 'page:https://reddit.com/', 'page' ]
    ] )( 'should describe how much %s covers as a %s', ( entry, scope ) => {
        expect( getEntryScope( entry ) ).toBe( scope );
    } );

    it( 'should label page entries for display', () => {
        expect( getEntryLabel( 'page:https://site.example/post' ) ).toBe( 'https://site.example/post (only this page)' );
        expect( getEntryLabel( 'site.example' ) ).toBe( 'site.example' );
    } );

    it( 'should recognise addresses that include a scheme', () => {
        expect( hasScheme( 'https://site.example' ) ).toBe( true );
        expect( hasScheme( 'localhost:3000' ) ).toBe( false );
    } );

    it.each( [
        [ 'x.com', 'x.com' ],
        [ '*.x.com', 'x.com' ],
        [ 'youtube.com/shorts', 'youtube.com' ],
        [ 'page:https://en.wikipedia.org/wiki/Gauntlet', 'en.wikipedia.org' ],
        [ 'reddit', '' ],
        [ '/watch?v=', '' ]
    ] )( 'should read the hostname of entry %s as "%s"', ( entry, hostname ) => {
        expect( getEntryHostname( entry ) ).toBe( hostname );
    } );

    it.each( [
        [ 'reddit.com', 'www.reddit.com', true ],
        [ 'old.reddit.com', 'reddit.com', true ],
        [ 'reddit', 'www.reddit.com', true ],
        [ '/watch?v=', 'youtube.com', true ],
        [ 'x.com', 'reddit.com', false ],
        [ 'reddit', 'x.com', false ]
    ] )( 'should say whether entry %s can block something on %s: %s', ( entry, hostname, overlaps ) => {
        expect( overlapsHostname( entry, hostname ) ).toBe( overlaps );
    } );
} );
