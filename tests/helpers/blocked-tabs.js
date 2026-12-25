const getBlockedPage = ( url, extra = '' ) => `chrome-extension://test/src/blocked.html?url=${encodeURIComponent( url )}${extra}`;

// Every tab whose page was replaced where it stood, as [ tabId, address ].
const getReplacedTabs = () => chrome.scripting.executeScript.mock.calls
    .map( ( [ { target, args } ] ) => [ target.tabId, args?.[ 0 ] ] )
    .filter( ( [ , address ] ) => String( address ).startsWith( 'chrome-extension://test/src/blocked.html' ) );

module.exports = { getBlockedPage, getReplacedTabs };
