( () => {
    'use strict';

    const homeFeed = 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer';
    const shortsRenderer = [
        'ytm-shorts-lockup-view-model',
        'ytm-shorts-lockup-view-model-v2',
        'ytd-reel-item-renderer'
    ].join( ', ' );
    const shortsShelf = [
        'ytd-reel-shelf-renderer',
        'ytd-rich-shelf-renderer[is-shorts]',
        `ytd-rich-shelf-renderer:has(${shortsRenderer}, [aria-label="Shorts - More actions"])`
    ].join( ', ' );
    const shortsCard = [
        shortsRenderer,
        'a[href^="/shorts/"]',
        'a[href^="https://www.youtube.com/shorts/"]'
    ].join( ', ' );
    let removalScheduled = false;

    function removeShorts() {
        if ( location.pathname !== '/' ) return;
        const feed = document.querySelector( homeFeed );
        if ( !feed ) return;

        for ( const shelf of feed.querySelectorAll( shortsShelf ) ) {
            ( shelf.closest( 'ytd-rich-section-renderer' ) ?? shelf ).remove();
        }
        for ( const card of feed.querySelectorAll( shortsCard ) ) {
            const item = card.closest( 'ytd-rich-item-renderer' );
            if ( item ) item.remove();
        }
    }

    function scheduleRemoval() {
        if ( removalScheduled || location.pathname !== '/' ) return;
        removalScheduled = true;
        requestAnimationFrame( () => {
            removalScheduled = false;
            removeShorts();
        } );
    }

    // YouTube can populate the feed after load and reuse it on in-page navigation.
    new MutationObserver( scheduleRemoval ).observe( document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [ 'href', 'is-shorts', 'aria-label', 'page-subtype' ]
    } );
    document.addEventListener( 'yt-navigate-finish', scheduleRemoval );
    window.addEventListener( 'popstate', scheduleRemoval );
    removeShorts();
} )();
