( function( root ) {
    const siteRules = root.InfinityGauntletSiteRules || ( typeof require === 'function' ? require( './site-rules' ) : null );

    // Every name the person sees for this feature, so renaming it is one change here.
    const LABELS = {
        feature: 'Earned time',
        groups: 'Earning groups',
        earnSites: 'Earn sites',
        earnSite: 'Earn site',
        earn: 'Earn',
        spendSites: 'Spend sites',
        spendSite: 'Spend site',
        spend: 'Spend',
        balance: 'Balance',
        owed: 'owed',
        borrowed: 'borrowed',
        earnedTime: 'earned time'
    };

    // Groups are settings, so they follow the person to other computers. Balances stay on the computer
    // where the time was spent, like allowances.
    const GROUPS_KEY = 'earnedTimeGroups';
    const BALANCES_KEY = 'earnedTime';
    // Where the on-page badge was dragged to, by site, on this device.
    const INDICATOR_POSITIONS_KEY = 'earnedTimeIndicatorPositions';
    const BLOCK_LIST_KEY = 'blockedUrls';
    // A group at exactly 0:00 can borrow: spending may then go this far below zero. An unused-up loan can be
    // topped up to the most a group may owe, until earning starts paying it back.
    const BORROW_MINUTES = [ 5, 10 ];
    const MAX_LOAN_MINUTES = 10;

    const MINUTE_MS = 60 * 1000;
    const HOUR_MS = 60 * MINUTE_MS;
    const DAY_MS = 24 * HOUR_MS;
    const WARNING_MS = MINUTE_MS;

    const DEFAULTS = { earnMinutes: 10, spendMinutes: 10, expiryDays: 7, capMinutes: 120 };
    const LIMITS = {
        earnMinutes: [ 1, 600 ],
        spendMinutes: [ 1, 600 ],
        expiryDays: [ 1, 365 ],
        capMinutes: [ 1, 1440 ]
    };

    function toWholeNumber( value, [ lowest, highest ], fallback ) {
        const number = Number( value );
        if ( !Number.isInteger( number ) ) return fallback;
        return Math.min( highest, Math.max( lowest, number ) );
    }

    function toEntries( value ) {
        return Array.isArray( value )
            ? value.filter( entry => typeof entry === 'string' && entry.trim().length > 0 ).map( entry => entry.trim() )
            : [];
    }

    function normalizeGroup( group ) {
        const numbers = Object.fromEntries( Object.keys( DEFAULTS ).map(
            name => [ name, toWholeNumber( group[ name ], LIMITS[ name ], DEFAULTS[ name ] ) ]
        ) );
        return {
            id: group.id,
            name: typeof group.name === 'string' && group.name.trim() ? group.name.trim() : 'Untitled group',
            earnSites: toEntries( group.earnSites ),
            spendSites: toEntries( group.spendSites ),
            ...numbers
        };
    }

    function toAddress( entry ) {
        const address = entry.replace( /^page:/i, '' );
        return siteRules.hasScheme( address ) ? address : `http://${address}`;
    }

    // The same rule however it was typed: example.com, www.example.com/ and https://example.com are one.
    function normalizeEntry( entry ) {
        const value = entry.trim().toLowerCase().replace( /\/+$/, '' );
        if ( /^page:/.test( value ) ) return value;
        return value.replace( /^https?:\/\//, '' ).replace( /^(\*\.|www\.)/, '' ).replace( /\/+$/, '' );
    }

    function isSameEntry( entry, otherEntry ) {
        return normalizeEntry( entry ) === normalizeEntry( otherEntry );
    }

    function listSites( groups ) {
        return groups.flatMap( group => [
            ...group.spendSites.map( entry => ( { entry, group, role: 'spend' } ) ),
            ...group.earnSites.map( entry => ( { entry, group, role: 'earn' } ) )
        ] );
    }

    // Rules may overlap, and the most specific one decides each page. Only the same rule twice clashes:
    // an Earn site belongs to one group, so a visit never earns twice, and no rule is both an Earn site and
    // a Spend site. The same Spend site can be in several groups. Null when `entry` may join `sites`.
    function findClash( entry, role, sites ) {
        return sites.find( site => ( role === 'earn' || site.role === 'earn' ) && isSameEntry( entry, site.entry ) ) || null;
    }

    function describeClash( entry, role, { group, role: existingRole } ) {
        const label = existingRole === 'spend' ? LABELS.spendSite : LABELS.earnSite;
        const rule = role === existingRole
            ? `An ${LABELS.earnSite} can be in one group only.`
            : `A site can\u2019t be both an ${LABELS.earnSite} and a ${LABELS.spendSite}.`;
        return `${entry} is already ${existingRole === 'earn' ? 'an' : 'a'} ${label} in ${group.name}. ${rule}`;
    }

    // Checks each entry against the ones before it: the other groups, then this group's Spend sites, then
    // its Earn sites. Returns what stops each one from being added, as { role, entry, text }.
    function findGroupProblems( group, others ) {
        const sites = listSites( others );
        const problems = [];
        for ( const role of [ 'spend', 'earn' ] ) {
            for ( const entry of group[ `${role}Sites` ] ) {
                const clash = findClash( entry, role, sites );
                if ( clash ) problems.push( { role, entry, text: describeClash( entry, role, clash ) } );
                else sites.push( { entry, group, role } );
            }
        }
        return problems;
    }

    // Saved groups keep these rules too, even when two computers changed them at once: the first group
    // that lists a site keeps it, and a group's Spend sites come before its Earn sites.
    function keepSitesApart( groups ) {
        const kept = [];
        return groups.map( group => {
            const dropped = findGroupProblems( group, kept );
            const isKept = role => entry => !dropped.some( problem => problem.role === role && problem.entry === entry );
            const cleaned = { ...group, spendSites: group.spendSites.filter( isKept( 'spend' ) ), earnSites: group.earnSites.filter( isKept( 'earn' ) ) };
            kept.push( cleaned );
            return cleaned;
        } );
    }

    // ---------- the block list ----------

    // The block list hard-blocks. The same rule can't also be an Earn site or a Spend site, though a
    // narrower or wider one can. These are a group's sites that are on the block list, as { role, entry, blockEntry }.
    function findBlockListClashes( group, blockedUrls ) {
        const blockEntries = toEntries( blockedUrls );
        return [ 'spend', 'earn' ].flatMap( role => group[ `${role}Sites` ]
            .map( entry => ( { role, entry, blockEntry: blockEntries.find( blocked => isSameEntry( entry, blocked ) ) } ) )
            .filter( clash => clash.blockEntry ) );
    }

    // The group sites that are the same rule as a new block list entry, as { entry, group, role }.
    function findSameSites( entry, groups ) {
        return listSites( groups ).filter( site => isSameEntry( entry, site.entry ) );
    }

    function removeSameSites( groups, entries ) {
        const isFree = entry => !entries.some( other => isSameEntry( entry, other ) );
        return groups.map( group => ( {
            ...group, earnSites: group.earnSites.filter( isFree ), spendSites: group.spendSites.filter( isFree )
        } ) );
    }

    // Saved settings can still disagree, such as after two computers changed them at once. The hard block wins.
    // A group saved with no name and no sites is a new one that was never filled in, so it is left out, and the next
    // save drops it.
    function isUnfinishedGroup( group ) {
        if ( !group || typeof group !== 'object' ) return false;
        const hasName = typeof group.name === 'string' && group.name.trim().length > 0;
        return !hasName && toEntries( group.earnSites ).length === 0 && toEntries( group.spendSites ).length === 0;
    }

    function readGroups( settings ) {
        const saved = settings?.[ GROUPS_KEY ];
        if ( !Array.isArray( saved ) ) return [];
        const groups = keepSitesApart( saved
            .filter( group => typeof group?.id === 'string' && group.id && !isUnfinishedGroup( group ) )
            .map( normalizeGroup ) );
        return removeSameSites( groups, toEntries( settings[ BLOCK_LIST_KEY ] ) );
    }

    // ---------- which rule decides a page ----------

    // A page rule is the most specific, then a longer hostname (a subdomain), then a longer path, then
    // query parameters and anchors. A word that matches any address is the least specific.
    function getSpecificity( entry ) {
        if ( /^page:/i.test( entry ) ) return [ 1, 0, 0, 0 ];
        const hostname = siteRules.getEntryHostname( entry )?.replace( /^www\./, '' );
        if ( !hostname ) return [ 0, 0, 0, 0 ];
        try {
            const url = new URL( toAddress( entry.replace( /^\*?\./, '' ) ) );
            return [ 0, hostname.length, url.pathname.replace( /\/+$/, '' ).length, url.search.length + url.hash.length ];
        } catch {
            return [ 0, hostname.length, 0, 0 ];
        }
    }

    function compareSpecificity( a, b ) {
        for ( let index = 0; index < a.length; index++ ) {
            if ( a[ index ] !== b[ index ] ) return a[ index ] - b[ index ];
        }
        return 0;
    }

    // Between rules that are just as specific, the strictest decides.
    const STRICTNESS = { block: 3, spend: 2, earn: 1 };

    // What decides this address: the block list (role 'block', with every entry on it that matches), the
    // Spend sites of one or more groups, or the Earn site of one group. Null when no rule matches.
    function resolveSite( url, groups, blockedUrls = [] ) {
        const matches = entry => siteRules.matchesEntry( url, entry );
        const blockEntries = toEntries( blockedUrls ).filter( matches );
        const candidates = [
            ...blockEntries.map( entry => ( { entry, role: 'block' } ) ),
            ...listSites( groups ).filter( site => matches( site.entry ) )
        ].map( candidate => ( { ...candidate, specificity: getSpecificity( candidate.entry ) } ) );
        if ( candidates.length === 0 ) return null;

        const rank = ( a, b ) => compareSpecificity( a.specificity, b.specificity ) || STRICTNESS[ a.role ] - STRICTNESS[ b.role ];
        const top = candidates.reduce( ( best, candidate ) => ( rank( candidate, best ) > 0 ? candidate : best ) );
        if ( top.role === 'block' ) return { role: 'block', blockEntries, groups: [] };
        const winners = candidates.filter( candidate => rank( candidate, top ) === 0 );
        const winningGroups = groups.filter( group => winners.some( winner => winner.group === group ) );
        return { role: top.role, blockEntries: [], groups: top.role === 'earn' ? winningGroups.slice( 0, 1 ) : winningGroups };
    }

    // The groups whose balance this address spends, or the one group it earns for. Null for neither,
    // including when a more specific block list entry hard-blocks it.
    function findSiteGroups( url, groups, blockedUrls = [] ) {
        const resolved = resolveSite( url, groups, blockedUrls );
        return resolved && resolved.role !== 'block' ? { role: resolved.role, groups: resolved.groups } : null;
    }

    // ---------- balances ----------

    // A group's balance is one signed figure. Earned time above zero is kept in hourly amounts, oldest first, so
    // each amount can expire on its own. Time below zero, `owedMs`, never expires, and earnings fill it first.
    // `loanMs` is how far below zero an open loan lets spending go; the first earning below zero closes it.
    function readGroupState( state, id ) {
        const saved = state?.[ id ] || {};
        const buckets = Array.isArray( saved.buckets )
            ? saved.buckets.filter( bucket => Array.isArray( bucket ) && Number.isFinite( bucket[ 0 ] ) && bucket[ 1 ] > 0 )
            : [];
        return {
            buckets,
            owedMs: saved.owedMs > 0 ? saved.owedMs : 0,
            loanMs: saved.loanMs > 0 ? saved.loanMs : 0,
            lastEarnAt: Number.isFinite( saved.lastEarnAt ) ? saved.lastEarnAt : 0,
            lastSpendAt: Number.isFinite( saved.lastSpendAt ) ? saved.lastSpendAt : 0
        };
    }

    function getLiveBuckets( groupState, group, now ) {
        return groupState.buckets.filter( ( [ earnedAt ] ) => earnedAt + group.expiryDays * DAY_MS > now );
    }

    function sumBuckets( buckets ) {
        return buckets.reduce( ( total, [ , ms ] ) => total + ms, 0 );
    }

    // Takes `ms` from the amounts that expire soonest. Returns what was taken.
    function takeSoonest( buckets, ms ) {
        let left = ms;
        while ( left > 0 && buckets.length > 0 ) {
            const used = Math.min( buckets[ 0 ][ 1 ], left );
            buckets[ 0 ][ 1 ] -= used;
            left -= used;
            if ( buckets[ 0 ][ 1 ] <= 0 ) buckets.shift();
        }
        return ms - left;
    }

    // Balances saved before the balance was one signed figure kept a loan's debt beside the earned time. They
    // become the same figure, the time less the debt: the debt takes the time that would expire soonest, and
    // what time can't cover stays owed, as a closed loan.
    function migrateGroupState( saved, group, now ) {
        if ( !saved || !( 'debtMs' in saved ) ) return saved;
        const { debtMs, ...rest } = saved;
        const groupState = readGroupState( { saved: rest }, 'saved' );
        const buckets = getLiveBuckets( groupState, group, now ).map( bucket => [ ...bucket ] );
        const debt = debtMs > 0 ? debtMs : 0;
        const owedMs = debt - takeSoonest( buckets, debt );
        return { ...rest, buckets, owedMs, loanMs: 0 };
    }

    // Time that can be spent: the earned time above zero.
    function getEarnedMs( groupState, group, now ) {
        return sumBuckets( getLiveBuckets( groupState, group, now ) );
    }

    function getBalanceMs( groupState, group, now ) {
        return getEarnedMs( groupState, group, now ) - groupState.owedMs;
    }

    function getLoanLeftMs( groupState ) {
        return Math.max( 0, groupState.loanMs - groupState.owedMs );
    }

    // What spending may still use: the earned time, then what is left of an open loan.
    function getSpendableMs( groupState, group, now ) {
        return getEarnedMs( groupState, group, now ) + getLoanLeftMs( groupState );
    }

    // The minutes a group can borrow now: at exactly 0:00 with no open loan, or more on an open loan that is used
    // up and not yet being paid back, up to the most a group may owe. Never with time above zero.
    function getBorrowMinutes( groupState, group, now ) {
        if ( getEarnedMs( groupState, group, now ) > 0 ) return [];
        if ( groupState.loanMs === 0 ) return groupState.owedMs === 0 ? BORROW_MINUTES : [];
        if ( getLoanLeftMs( groupState ) > 0 ) return [];
        return BORROW_MINUTES.filter( minutes => groupState.loanMs + minutes * MINUTE_MS <= MAX_LOAN_MINUTES * MINUTE_MS );
    }

    function borrow( groupState, minutes ) {
        return { ...groupState, loanMs: groupState.loanMs + minutes * MINUTE_MS };
    }

    // Two tabs reporting the same seconds, such as a mini player and the page in front, count them once.
    function getNewMs( activeMs, lastAt, now ) {
        if ( !lastAt || lastAt > now ) return activeMs;
        return Math.min( activeMs, now - lastAt );
    }

    function addToBuckets( buckets, ms, now ) {
        const hour = Math.floor( now / HOUR_MS ) * HOUR_MS;
        const last = buckets[ buckets.length - 1 ];
        if ( ms > 0 && last?.[ 0 ] === hour ) last[ 1 ] += ms;
        else if ( ms > 0 ) buckets.push( [ hour, ms ] );
        return buckets;
    }

    // Earnings bring a balance below zero back up first. The cap only limits the time above zero.
    function earn( groupState, group, activeMs, now ) {
        const newMs = getNewMs( activeMs, groupState.lastEarnAt, now );
        const buckets = getLiveBuckets( groupState, group, now ).map( bucket => [ ...bucket ] );
        const room = Math.max( 0, group.capMinutes * MINUTE_MS - sumBuckets( buckets ) );
        const earned = Math.round( newMs * group.spendMinutes / group.earnMinutes );
        const filled = Math.min( groupState.owedMs, earned );
        addToBuckets( buckets, Math.min( room, earned - filled ), now );
        const loanMs = filled > 0 ? 0 : groupState.loanMs;
        return { ...groupState, buckets, owedMs: groupState.owedMs - filled, loanMs, lastEarnAt: now };
    }

    // Takes back time that was earned while a Spend site turned out to be in use, newest first.
    function unearn( groupState, ms ) {
        let left = Math.round( ms );
        const buckets = groupState.buckets.map( bucket => [ ...bucket ] );
        while ( left > 0 && buckets.length > 0 ) {
            const last = buckets[ buckets.length - 1 ];
            const taken = Math.min( last[ 1 ], left );
            last[ 1 ] -= taken;
            left -= taken;
            if ( last[ 1 ] <= 0 ) buckets.pop();
        }
        return { ...groupState, buckets };
    }

    function getOverlapMs( [ start, end ], periods ) {
        return periods.reduce( ( total, [ otherStart, otherEnd ] ) => (
            total + Math.max( 0, Math.min( end, otherEnd ) - Math.max( start, otherStart ) )
        ), 0 );
    }

    // A Spend site in several groups uses the time that would expire soonest first, from whichever group
    // holds it, so none goes to waste. Only then does it spend an open loan, in the order of the settings.
    // `items` are { group, state }, and the result is their new states.
    function spend( items, activeMs, now ) {
        const lastSpendAt = Math.max( 0, ...items.map( ( { state } ) => state.lastSpendAt ) );
        let left = Math.round( getNewMs( activeMs, lastSpendAt, now ) );
        const live = items.map( ( { group, state } ) => ( {
            group, buckets: getLiveBuckets( state, group, now ).map( bucket => [ ...bucket ] ), owedMs: state.owedMs
        } ) );
        const expiresAt = ( { group, buckets } ) => buckets[ 0 ][ 0 ] + group.expiryDays * DAY_MS;

        while ( left > 0 ) {
            const soonest = live.filter( item => item.buckets.length > 0 )
                .reduce( ( best, item ) => ( !best || expiresAt( item ) < expiresAt( best ) ? item : best ), null );
            if ( !soonest ) break;
            left -= takeSoonest( soonest.buckets, Math.min( left, soonest.buckets[ 0 ][ 1 ] ) );
        }
        items.forEach( ( { state }, index ) => {
            const borrowed = Math.min( left, getLoanLeftMs( { ...state, owedMs: live[ index ].owedMs } ) );
            live[ index ].owedMs += borrowed;
            left -= borrowed;
        } );
        return items.map( ( { state }, index ) => ( {
            ...state, buckets: live[ index ].buckets, owedMs: live[ index ].owedMs, lastSpendAt: now
        } ) );
    }

    // ---------- changes ----------

    function hasNewEntry( entries, otherEntries ) {
        const known = otherEntries.map( entry => entry.toLowerCase() );
        return entries.some( entry => !known.includes( entry.toLowerCase() ) );
    }

    // A change that lets more time be spent waits like removing a block does. Anything else is instant.
    function isWeakerGroup( next, previous ) {
        if ( !previous ) return false;
        return hasNewEntry( previous.spendSites, next.spendSites ) ||
            hasNewEntry( next.earnSites, previous.earnSites ) ||
            next.spendMinutes * previous.earnMinutes > previous.spendMinutes * next.earnMinutes ||
            next.capMinutes > previous.capMinutes ||
            next.expiryDays > previous.expiryDays;
    }

    // ---------- words ----------

    function formatBalance( ms ) {
        const totalSeconds = Math.max( 0, Math.floor( ms / 1000 ) );
        const hours = Math.floor( totalSeconds / 3600 );
        const minutes = Math.floor( totalSeconds / 60 ) % 60;
        const seconds = String( totalSeconds % 60 ).padStart( 2, '0' );
        return hours > 0 ? `${hours}:${String( minutes ).padStart( 2, '0' )}:${seconds}` : `${minutes}:${seconds}`;
    }

    function formatSignedBalance( ms ) {
        return ms < 0 && Math.floor( -ms / 1000 ) > 0 ? `\u2212${formatBalance( -ms )}` : formatBalance( ms );
    }

    function isOwing( ms ) {
        return Math.floor( -ms / 1000 ) > 0;
    }

    const DURATION_UNITS = { hours: [ 'hr', 'hrs' ], minutes: [ 'min', 'mins' ], seconds: [ 'sec', 'secs' ] };

    // "hr" for exactly 1, "hrs" for any other amount, including 0 and 0.5.
    function nameDurationUnit( unit, amount ) {
        return DURATION_UNITS[ unit ][ amount === 1 ? 0 : 1 ];
    }

    // Every time shown in words is built here, so they all read alike: its hours, minutes and seconds, leaving out
    // the ones at zero. No sign, so the words around it can say which way it goes.
    function getDurationParts( ms ) {
        const totalSeconds = Math.floor( Math.abs( ms ) / 1000 );
        const parts = [
            { value: Math.floor( totalSeconds / 3600 ), unit: 'hours' },
            { value: Math.floor( totalSeconds / 60 ) % 60, unit: 'minutes' },
            { value: totalSeconds % 60, unit: 'seconds' }
        ].filter( part => part.value > 0 );
        const shown = parts.length > 0 ? parts : [ { value: 0, unit: 'minutes' } ];
        return shown.map( ( { value, unit } ) => ( { value, unit: nameDurationUnit( unit, value ) } ) );
    }

    // "2 hrs 35 mins 5 secs", "1 hr 1 min 1 sec", "45 secs" or "0 mins".
    function formatDurationWords( ms ) {
        return getDurationParts( ms ).map( ( { value, unit } ) => `${value} ${unit}` ).join( ' ' );
    }

    function formatMinutes( minutes ) {
        return formatDurationWords( minutes * 60000 );
    }

    function formatSeconds( seconds ) {
        return formatDurationWords( seconds * 1000 );
    }

    // A balance as a word and an amount: "Earned 14 mins 34 secs", "Borrowed 2 mins" while a loan is being spent, or
    // "Owes 6 mins", which earnings fill first. `tone` is null at or above zero.
    function describeBalanceWords( ms, { isBorrowing = false } = {} ) {
        const tone = !isOwing( ms ) ? null : isBorrowing ? 'borrowed' : 'owed';
        const word = { borrowed: 'Borrowed', owed: 'Owes' }[ tone ] || 'Earned';
        return { word, amount: formatDurationWords( ms ), tone };
    }

    function getGreatestDivisor( a, b ) {
        return b === 0 ? a : getGreatestDivisor( b, a % b );
    }

    // Minutes to spend per minute earned, as in "1 : 0.5".
    const RATE_FACTOR_LIMITS = [ 0.05, 10 ];

    // "0.5" or "×0.5" spends half a minute per minute earned, kept as whole minutes (2 earned for 1 spent).
    // Null when it isn't a number within the limits, with at most two decimals.
    function parseRateFactor( text ) {
        const match = String( text ).trim().match( /^[x\u00d7*]?\s*(\d*(?:\.\d{1,2})?)$/i );
        const factor = Number( match?.[ 1 ] );
        if ( !match?.[ 1 ] || !( factor >= RATE_FACTOR_LIMITS[ 0 ] && factor <= RATE_FACTOR_LIMITS[ 1 ] ) ) return null;
        const scale = 10 ** ( match[ 1 ].split( '.' )[ 1 ] || '' ).length;
        const spend = Math.round( factor * scale );
        const divisor = getGreatestDivisor( scale, spend );
        return { earnMinutes: scale / divisor, spendMinutes: spend / divisor };
    }

    function formatRateFactor( { earnMinutes, spendMinutes } ) {
        return String( Number( ( spendMinutes / earnMinutes ).toFixed( 2 ) ) );
    }

    function describeRate( group ) {
        return `${formatMinutes( group.earnMinutes )} on ${LABELS.earnSites} earns ${formatMinutes( group.spendMinutes )}`;
    }

    const api = {
        LABELS,
        GROUPS_KEY,
        BALANCES_KEY,
        INDICATOR_POSITIONS_KEY,
        BLOCK_LIST_KEY,
        BORROW_MINUTES,
        MAX_LOAN_MINUTES,
        DEFAULTS,
        LIMITS,
        WARNING_MS,
        DAY_MS,
        MINUTE_MS,
        normalizeGroup,
        readGroups,
        isUnfinishedGroup,
        findSiteGroups,
        findGroupProblems,
        findBlockListClashes,
        findSameSites,
        removeSameSites,
        isSameEntry,
        resolveSite,
        getBorrowMinutes,
        borrow,
        readGroupState,
        migrateGroupState,
        getEarnedMs,
        getSpendableMs,
        getBalanceMs,
        getNewMs,
        earn,
        unearn,
        spend,
        getOverlapMs,
        isWeakerGroup,
        formatBalance,
        formatSignedBalance,
        isOwing,
        formatMinutes,
        formatDurationWords,
        getDurationParts,
        nameDurationUnit,
        formatSeconds,
        describeBalanceWords,
        describeRate,
        RATE_FACTOR_LIMITS,
        parseRateFactor,
        formatRateFactor
    };

    root.InfinityGauntletEarnedTime = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : window );
