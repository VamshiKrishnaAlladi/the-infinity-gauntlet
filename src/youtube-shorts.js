( () => {
    'use strict';

    const { HIDE_SHORTS_KEY, watchFeature } = globalThis.InfinityGauntletYouTube;
    const STYLE_ID = 'infinity-gauntlet-hide-shorts-style';
    const homeFeed = 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer';
    const shortsRenderer = [
        'ytm-shorts-lockup-view-model',
        'ytm-shorts-lockup-view-model-v2',
        'ytd-reel-item-renderer'
    ].join( ', ' );
    const shortsShelfContent = `${shortsRenderer}, [aria-label="Shorts - More actions"]`;
    const shortsCard = [
        shortsRenderer,
        'a[href^="/shorts/"]',
        'a[href^="https://www.youtube.com/shorts/"]'
    ].join( ', ' );
    // CSS cannot nest :has(), so sections repeat the shelf conditions.
    const hiddenItems = [
        'ytd-reel-shelf-renderer',
        'ytd-rich-shelf-renderer[is-shorts]',
        `ytd-rich-shelf-renderer:has(${shortsShelfContent})`,
        'ytd-rich-section-renderer:has(ytd-reel-shelf-renderer, ytd-rich-shelf-renderer[is-shorts])',
        `ytd-rich-section-renderer:has(ytd-rich-shelf-renderer :is(${shortsShelfContent}))`,
        `ytd-rich-item-renderer:has(${shortsCard})`
    ].map( selector => `${homeFeed} ${selector}` ).join( ', ' );

    // Hiding with CSS, rather than removing nodes, lets the switch bring Shorts back without a reload.
    const style = document.createElement( 'style' );
    style.id = STYLE_ID;
    style.textContent = `${hiddenItems} { display: none !important; }`;

    watchFeature( HIDE_SHORTS_KEY, enabled => {
        if ( enabled ) ( document.head || document.documentElement ).append( style );
        else style.remove();
    } );
} )();
