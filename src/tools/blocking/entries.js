import '../../utils/site-rules.js';
import { requestFromWorker } from '../worker-request.js';

const siteRules = globalThis.InfinityGauntletSiteRules;

function countOf( count, noun ) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function describeBlockList( entries, separator = ', ' ) {
    const pageCount = entries.filter( entry => siteRules.getEntryScope( entry ) === 'page' ).length;
    const siteCount = entries.length - pageCount;
    const parts = [];
    if ( siteCount > 0 ) parts.push( countOf( siteCount, 'site' ) );
    if ( pageCount > 0 ) parts.push( countOf( pageCount, 'page' ) );
    return parts.length > 0 ? `${parts.join( separator )} blocked` : 'Nothing blocked yet';
}

export async function describeStatus() {
    const { urls } = await requestFromWorker( { type: 'getBlockedUrls' } );
    return describeBlockList( urls, ' and ' );
}

export function getEntryTitle( entry ) {
    return entry.replace( /^page:/i, '' ).replace( /^https?:\/\//i, '' );
}

function parseWebAddress( value ) {
    try {
        const url = new URL( siteRules.hasScheme( value ) ? value : `http://${value}` );
        const isNamed = /[^.]\.[^.]/.test( url.hostname ) || url.hostname === 'localhost' || url.hostname.startsWith( '[' );
        return [ 'http:', 'https:' ].includes( url.protocol ) && isNamed ? url : null;
    } catch {
        return null;
    }
}

// Turns what someone typed into the entry to save, or null when it isn't an address.
export function toEntry( value, scope ) {
    const url = parseWebAddress( value.trim() );
    if ( !url ) return null;
    if ( scope === 'page' ) return siteRules.toPageEntry( url.href );

    const site = siteRules.toSiteEntry( url.href );
    return scope === 'section' ? `${site}${url.pathname.replace( /\/+$/, '' )}${url.search}` : site;
}

export function hasEntry( entries, entry ) {
    return entries.some( existing => existing.trim().toLowerCase() === entry.toLowerCase() );
}
