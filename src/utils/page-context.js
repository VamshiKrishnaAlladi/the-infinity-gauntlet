import './site-rules.js';

const { toSiteEntry } = globalThis.InfinityGauntletSiteRules;
const BLOCKED_PAGE = 'src/blocked.html';
const EXTENSION_STORES = [ 'https://chromewebstore.google.com/', 'https://chrome.google.com/webstore' ];
const SHARED_SECOND_LEVELS = [ 'ac', 'co', 'com', 'edu', 'gov', 'net', 'org' ];

function parseUrl( value ) {
    try {
        return new URL( value );
    } catch {
        return null;
    }
}

function isWebPage( url ) {
    return [ 'http:', 'https:' ].includes( url?.protocol );
}

function getBlockedAddress( tabUrl ) {
    if ( !tabUrl?.startsWith( chrome.runtime.getURL( BLOCKED_PAGE ) ) ) return null;
    return new URL( tabUrl ).searchParams.get( 'url' );
}

function describeSite( url ) {
    return { url, site: toSiteEntry( url ), hostname: new URL( url ).hostname };
}

// `kind` is what the popup can do here: 'site', 'blocked' (a site behind the blocked page), 'file' or 'browser'.
export async function getPageContext( tab ) {
    const blockedAddress = getBlockedAddress( tab?.url );
    if ( isWebPage( parseUrl( blockedAddress ) ) ) {
        return { kind: 'blocked', tabId: tab.id, title: 'Blocked page', ...describeSite( blockedAddress ) };
    }

    const url = parseUrl( tab?.url );
    const isStore = EXTENSION_STORES.some( store => tab?.url?.startsWith( store ) );
    if ( isWebPage( url ) && !isStore ) {
        return { kind: 'site', tabId: tab.id, title: tab.title || '', ...describeSite( tab.url ) };
    }

    if ( url?.protocol === 'file:' && await chrome.extension.isAllowedFileSchemeAccess() ) {
        return { kind: 'file', tabId: tab.id, title: tab.title || '', url: tab.url };
    }

    return { kind: 'browser' };
}

// The letter people know the site by: "W" for en.wikipedia.org and "B" for news.bbc.co.uk.
export function getSiteInitial( hostname ) {
    const labels = hostname.split( '.' );
    const isAddress = /^[\d.]+$/.test( hostname ) || hostname.startsWith( '[' );
    if ( isAddress || labels.length === 1 ) return hostname.replace( '[', '' ).charAt( 0 ).toUpperCase();

    labels.pop();
    if ( labels.length > 1 && SHARED_SECOND_LEVELS.includes( labels.at( -1 ) ) ) labels.pop();
    return labels.at( -1 ).charAt( 0 ).toUpperCase();
}
