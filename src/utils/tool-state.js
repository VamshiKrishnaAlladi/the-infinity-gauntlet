( function( root ) {
    // Every tool predates its switch, so a missing value means on.
    function getToolKey( toolId ) {
        return `toolEnabled:${toolId}`;
    }

    function isToolEnabled( settings, toolId ) {
        return settings?.[ getToolKey( toolId ) ] !== false;
    }

    const api = { getToolKey, isToolEnabled };

    root.InfinityGauntletToolState = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
