( function( root ) {
    const PAGE_RULE_PREFIX = 'page:';
    const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;
    const PAGE_RULE_PATTERN = /^page:[a-z][a-z0-9+.-]*:\/\//i;
    const HOSTNAME_KEYWORD_PATTERN = /^[^.:/?#]+\.?$/;
    const URL_FRAGMENT_PATTERN = /^[^.:/?#]*[/?#]/;
    const ROUTE_HASH_PATTERN = /^#!?\//;
    const WEB_PROTOCOLS = [ 'http:', 'https:' ];
    const DEFAULT_PORTS = { 'http:': '80', 'https:': '443' };

    function hasScheme( value ) {
        return SCHEME_PATTERN.test( value );
    }

    function parseUrl( value ) {
        try {
            return new URL( hasScheme( value ) ? value : `http://${value}` );
        } catch {
            return null;
        }
    }

    function isWebUrl( url ) {
        return WEB_PROTOCOLS.includes( url.protocol );
    }

    function parseAddress( value ) {
        const url = parseUrl( value );
        if ( !url ) return null;

        return {
            protocol: isWebUrl( url ) ? 'web' : url.protocol,
            hostname: url.hostname.toLowerCase().replace( /\.$/, '' ),
            port: url.port,
            defaultPort: DEFAULT_PORTS[ url.protocol ] || '',
            path: url.pathname.toLowerCase().replace( /\/+$/, '' ),
            params: [ ...new URLSearchParams( url.search.toLowerCase() ) ],
            hash: url.hash.toLowerCase()
        };
    }

    function matchesHostname( hostname, ruleHostname ) {
        if ( hostname === ruleHostname ) return true;
        return ruleHostname.length > 0 && hostname.endsWith( `.${ruleHostname}` );
    }

    function isWordCharacter( character ) {
        return /^[a-z0-9]$/.test( character );
    }

    // Keeps /post/1 from matching /post/12 while still covering /post/1/comments and /post/1.html.
    function startsWithWholeWord( value, prefix ) {
        if ( !value.startsWith( prefix ) ) return false;
        return !isWordCharacter( prefix.slice( -1 ) ) || !isWordCharacter( value.charAt( prefix.length ) );
    }

    function matchesParams( targetParams, ruleParams ) {
        return ruleParams.every( ( [ name, value ] ) => targetParams.some(
            ( [ targetName, targetValue ] ) => targetName === name && ( value === '' || targetValue === value )
        ) );
    }

    function matchesAddress( target, rule, { exactPage } ) {
        if ( target.protocol !== rule.protocol ) return false;
        if ( rule.port && rule.port !== ( target.port || target.defaultPort ) ) return false;

        const isSameHost = exactPage
            ? target.hostname === rule.hostname
            : matchesHostname( target.hostname, rule.hostname );
        if ( !isSameHost ) return false;

        const isSamePath = exactPage || rule.params.length > 0
            ? target.path === rule.path
            : startsWithWholeWord( target.path, rule.path );
        if ( !isSamePath || !matchesParams( target.params, rule.params ) ) return false;

        return exactPage
            ? !rule.hash || target.hash === rule.hash
            : startsWithWholeWord( target.hash, rule.hash );
    }

    function isPageEntry( entry ) {
        return PAGE_RULE_PATTERN.test( entry );
    }

    function matchesEntry( targetUrl, entry ) {
        const target = parseAddress( targetUrl );
        if ( !target ) return false;

        if ( isPageEntry( entry ) ) {
            const page = parseAddress( entry.slice( PAGE_RULE_PREFIX.length ) );
            return Boolean( page ) && matchesAddress( target, page, { exactPage: true } );
        }

        if ( HOSTNAME_KEYWORD_PATTERN.test( entry ) ) return target.hostname.includes( entry.toLowerCase() );

        const rule = URL_FRAGMENT_PATTERN.test( entry ) ? null : parseAddress( entry.replace( /^\*?\./, '' ) );
        if ( !rule ) return targetUrl.toLowerCase().includes( entry.toLowerCase() );

        return matchesAddress( target, rule, { exactPage: false } );
    }

    // Empty for an entry that isn't tied to one site, such as a single word.
    function getEntryHostname( entry ) {
        if ( isPageEntry( entry ) ) return parseAddress( entry.slice( PAGE_RULE_PREFIX.length ) )?.hostname || '';
        if ( HOSTNAME_KEYWORD_PATTERN.test( entry ) || URL_FRAGMENT_PATTERN.test( entry ) ) return '';
        return parseAddress( entry.replace( /^\*?\./, '' ) )?.hostname || '';
    }

    // Whether the entry can block anything on this hostname or its subdomains.
    function overlapsHostname( entry, hostname ) {
        if ( HOSTNAME_KEYWORD_PATTERN.test( entry ) ) return hostname.includes( entry.toLowerCase() );
        const entryHostname = getEntryHostname( entry );
        return !entryHostname || matchesHostname( entryHostname, hostname ) || matchesHostname( hostname, entryHostname );
    }

    function toSiteEntry( value ) {
        const url = parseUrl( value );
        if ( !url || !isWebUrl( url ) ) return value;

        const hostname = url.hostname.replace( /\.$/, '' );
        const withoutWww = hostname.replace( /^www\./, '' );
        const siteHostname = withoutWww.includes( '.' ) ? withoutWww : hostname;
        return url.port ? `${siteHostname}:${url.port}` : siteHostname;
    }

    function toPageUrl( value ) {
        const url = parseUrl( value );
        if ( !url ) return null;
        if ( !ROUTE_HASH_PATTERN.test( url.hash ) ) url.hash = '';
        return url.href;
    }

    function toPageEntry( value ) {
        const pageUrl = toPageUrl( value );
        return pageUrl && `${PAGE_RULE_PREFIX}${pageUrl}`;
    }

    function getEntryScope( entry ) {
        if ( isPageEntry( entry ) ) return 'page';
        if ( HOSTNAME_KEYWORD_PATTERN.test( entry ) ) return 'site';

        const rule = URL_FRAGMENT_PATTERN.test( entry ) ? null : parseAddress( entry.replace( /^\*?\./, '' ) );
        const isWholeSite = Boolean( rule ) && !rule.path && rule.params.length === 0 && !rule.hash;
        return isWholeSite ? 'site' : 'section';
    }

    function getEntryLabel( entry ) {
        return isPageEntry( entry ) ? `${entry.slice( PAGE_RULE_PREFIX.length )} (only this page)` : entry;
    }

    const api = {
        hasScheme,
        matchesHostname,
        matchesEntry,
        toSiteEntry,
        toPageUrl,
        toPageEntry,
        getEntryHostname,
        overlapsHostname,
        getEntryScope,
        getEntryLabel
    };

    root.InfinityGauntletSiteRules = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
