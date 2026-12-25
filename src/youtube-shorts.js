( () => {
    'use strict';

    const { HIDE_SHORTS_KEY, HIDE_OTHER_SHORTS_KEY, watchFeature } = globalThis.InfinityGauntletYouTube;
    const homeFeed = 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer';
    const shortsRenderers = [ 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2', 'ytd-reel-item-renderer' ];
    const shortsRenderer = shortsRenderers.join( ', ' );
    const shortsShelfContent = `${shortsRenderer}, [aria-label="Shorts - More actions"]`;
    const shortsAddresses = [ '[href^="/shorts/"]', '[href^="https://www.youtube.com/shorts/"]' ];
    const shortsLink = shortsAddresses.map( address => `a${address}` ).join( ', ' );
    // Only the picture, because a video's description can link to a Short.
    const shortsPicture = shortsAddresses.map( address => `a#thumbnail${address}` ).join( ', ' );
    const shortsCard = `${shortsRenderer}, ${shortsLink}`;
    // CSS cannot nest :has(), so sections repeat the shelf conditions.
    const gridItems = [
        'ytd-reel-shelf-renderer',
        'ytd-rich-shelf-renderer[is-shorts]',
        `ytd-rich-shelf-renderer:has(${shortsShelfContent})`,
        'ytd-rich-section-renderer:has(ytd-reel-shelf-renderer, ytd-rich-shelf-renderer[is-shorts])',
        `ytd-rich-section-renderer:has(ytd-rich-shelf-renderer :is(${shortsShelfContent}))`,
        `ytd-rich-item-renderer:has(${shortsCard})`
    ];

    const shortsTab = 'yt-tab-shape[tab-title="Shorts"]';
    // Someone who opened a Shorts tab asked for Shorts. Hiding them there would leave an empty page.
    const otherPages = [
        `ytd-browse:not([page-subtype="home"]):not(:has(${shortsTab}[aria-selected="true"]))`,
        'ytd-search',
        'ytd-watch-flexy'
    ];
    const otherItems = [
        ...gridItems,
        'ytd-item-section-renderer:has(> #contents > ytd-reel-shelf-renderer:only-child)',
        `ytd-shelf-renderer:has(${shortsCard}):not(:has(a[href^="/watch"]))`,
        `grid-shelf-view-model:has(${shortsCard})`,
        `yt-lockup-view-model:has(${shortsLink})`,
        `ytd-video-renderer:has(${shortsPicture})`,
        `ytd-grid-video-renderer:has(${shortsPicture})`,
        `ytd-compact-video-renderer:has(${shortsPicture})`,
        ...shortsRenderers
    ];
    const otherRules = [
        ...otherPages.flatMap( page => otherItems.map( item => `${page} ${item}` ) ),
        `${shortsTab}:not([aria-selected="true"])`,
        'ytd-guide-entry-renderer:has(a[title="Shorts"])',
        'ytd-mini-guide-entry-renderer:has(a[href^="/shorts/"])'
    ];

    // Hiding with CSS, rather than removing nodes, lets the switch bring Shorts back without a reload.
    function hideWhile( key, selectors ) {
        const style = document.createElement( 'style' );
        style.dataset.infinityGauntlet = key;
        // A rule each, so a selector that a browser doesn't know can't switch off the others.
        style.textContent = selectors.map( selector => `${selector} { display: none !important; }` ).join( '\n' );
        watchFeature( key, enabled => {
            if ( enabled ) ( document.head || document.documentElement ).append( style );
            else style.remove();
        } );
    }

    hideWhile( HIDE_SHORTS_KEY, gridItems.map( selector => `${homeFeed} ${selector}` ) );
    hideWhile( HIDE_OTHER_SHORTS_KEY, otherRules );
} )();
