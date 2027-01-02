const earnedTime = require( '../../src/utils/earned-time' );

const { MINUTE_MS, DAY_MS } = earnedTime;
const NOW = Date.UTC( 2026, 11, 31, 12, 30 );

function makeGroup( overrides = {} ) {
    return earnedTime.normalizeGroup( { id: 'g1', name: 'Learning', earnSites: [], spendSites: [], ...overrides } );
}

function stateWith( buckets, extra = {} ) {
    return { buckets, owedMs: 0, loanMs: 0, lastEarnAt: 0, lastSpendAt: 0, ...extra };
}

describe( 'Earned time', () => {
    describe( 'labels', () => {
        it( 'names the sites Earn sites and Spend sites', () => {
            expect( earnedTime.LABELS.earnSites ).toBe( 'Earn sites' );
            expect( earnedTime.LABELS.spendSites ).toBe( 'Spend sites' );
            expect( JSON.stringify( earnedTime.LABELS ).toLowerCase() ).not.toContain( 'study' );
        } );
    } );

    describe( 'normalizeGroup', () => {
        it( 'fills in the defaults', () => {
            expect( makeGroup() ).toEqual( {
                id: 'g1', name: 'Learning', earnSites: [], spendSites: [],
                earnMinutes: 10, spendMinutes: 10, expiryDays: 7, capMinutes: 120
            } );
        } );

        it( 'keeps numbers within their limits and drops blank sites', () => {
            const group = makeGroup( { earnMinutes: 0, spendMinutes: 9999, expiryDays: 'x', capMinutes: 30, earnSites: [ ' a.com ', '', 7 ] } );
            expect( group ).toMatchObject( { earnMinutes: 1, spendMinutes: 600, expiryDays: 7, capMinutes: 30, earnSites: [ 'a.com' ] } );
        } );
    } );

    describe( 'isSameEntry', () => {
        it.each( [
            [ 'youtube.com', 'www.youtube.com' ],
            [ 'youtube.com', 'https://youtube.com/' ],
            [ 'YouTube.com/Watch', 'youtube.com/watch/' ]
        ] )( '%s is the same rule as %s', ( entry, other ) => {
            expect( earnedTime.isSameEntry( entry, other ) ).toBe( true );
        } );

        it.each( [
            [ 'youtube.com', 'youtube.com/watch' ],
            [ 'youtube.com/shorts', 'youtube.com/watch' ],
            [ 'youtube.com', 'm.youtube.com' ]
        ] )( '%s is not the same rule as %s', ( entry, other ) => {
            expect( earnedTime.isSameEntry( entry, other ) ).toBe( false );
        } );
    } );

    describe( 'findGroupProblems', () => {
        it( 'stops a site from being an Earn site and a Spend site in one group', () => {
            const problems = earnedTime.findGroupProblems( makeGroup( { earnSites: [ 'a.com' ], spendSites: [ 'a.com' ] } ), [] );
            expect( problems ).toEqual( [ expect.objectContaining( { role: 'earn', entry: 'a.com' } ) ] );
            expect( problems[ 0 ].text ).toContain( 'can\u2019t be both an Earn site and a Spend site' );
        } );

        it( 'stops an Earn site from being in two groups', () => {
            const other = makeGroup( { id: 'g2', name: 'Work', earnSites: [ 'www.a.com' ] } );
            const problems = earnedTime.findGroupProblems( makeGroup( { earnSites: [ 'a.com' ] } ), [ other ] );
            expect( problems ).toEqual( [ expect.objectContaining( { role: 'earn', entry: 'a.com' } ) ] );
            expect( problems[ 0 ].text ).toContain( 'Work' );
        } );

        it( 'stops a Spend site that is an Earn site in another group', () => {
            const other = makeGroup( { id: 'g2', earnSites: [ 'a.com' ] } );
            expect( earnedTime.findGroupProblems( makeGroup( { spendSites: [ 'a.com' ] } ), [ other ] ) ).toHaveLength( 1 );
        } );

        it( 'allows the same Spend site in several groups', () => {
            const other = makeGroup( { id: 'g2', spendSites: [ 'youtube.com' ] } );
            expect( earnedTime.findGroupProblems( makeGroup( { spendSites: [ 'youtube.com' ] } ), [ other ] ) ).toEqual( [] );
        } );

        it( 'allows overlapping rules that are not the same', () => {
            const other = makeGroup( { id: 'g2', earnSites: [ 'youtube.com/watch' ] } );
            const group = makeGroup( { spendSites: [ 'youtube.com' ], earnSites: [ 'linkedin.com/learning' ] } );
            expect( earnedTime.findGroupProblems( group, [ other ] ) ).toEqual( [] );
        } );
    } );

    describe( 'readGroups', () => {
        it( 'reads nothing when there are no groups', () => {
            expect( earnedTime.readGroups( {} ) ).toEqual( [] );
            expect( earnedTime.readGroups( { earnedTimeGroups: 'nope' } ) ).toEqual( [] );
        } );

        it( 'leaves out a group that was never filled in, but keeps a named one without sites', () => {
            const groups = earnedTime.readGroups( { earnedTimeGroups: [
                { id: 'stuck', name: ' ', earnSites: [], spendSites: [] },
                { id: 'bare' },
                { id: 'kept', name: 'Kept', earnSites: [], spendSites: [] },
                { id: 'sites', earnSites: [ 'x.com' ] }
            ] } );
            expect( groups.map( group => [ group.id, group.name ] ) ).toEqual( [ [ 'kept', 'Kept' ], [ 'sites', 'Untitled group' ] ] );
        } );

        it( 'keeps saved groups apart, the first group winning', () => {
            const groups = earnedTime.readGroups( { earnedTimeGroups: [
                { id: 'a', name: 'A', earnSites: [ 'x.com' ] },
                { id: 'b', name: 'B', earnSites: [ 'x.com', 'y.com' ], spendSites: [ 'z.com' ] },
                { name: 'No id' }
            ] } );
            expect( groups.map( group => group.id ) ).toEqual( [ 'a', 'b' ] );
            expect( groups[ 1 ].earnSites ).toEqual( [ 'y.com' ] );
        } );

        it( 'lets the block list win over the same rule, but not over an overlapping one', () => {
            const groups = earnedTime.readGroups( {
                earnedTimeGroups: [ { id: 'a', spendSites: [ 'youtube.com', 'youtube.com/watch' ], earnSites: [ 'news.com/learn' ] } ],
                blockedUrls: [ 'www.youtube.com', 'news.com' ]
            } );
            expect( groups[ 0 ].spendSites ).toEqual( [ 'youtube.com/watch' ] );
            expect( groups[ 0 ].earnSites ).toEqual( [ 'news.com/learn' ] );
        } );
    } );

    describe( 'findBlockListClashes and findSameSites', () => {
        it( 'finds only the same rule on the block list', () => {
            const group = makeGroup( { spendSites: [ 'youtube.com', 'reddit.com/r/videos' ], earnSites: [ 'khanacademy.org' ] } );
            expect( earnedTime.findBlockListClashes( group, [ 'https://youtube.com', 'reddit.com', 'khanacademy.org/feed' ] ) ).toEqual( [
                { role: 'spend', entry: 'youtube.com', blockEntry: 'https://youtube.com' }
            ] );
        } );

        it( 'finds the group sites a new block list entry would replace', () => {
            const groups = [
                makeGroup( { id: 'a', name: 'A', spendSites: [ 'youtube.com' ] } ),
                makeGroup( { id: 'b', name: 'B', spendSites: [ 'youtube.com', 'youtube.com/watch' ] } )
            ];
            expect( earnedTime.findSameSites( 'www.youtube.com', groups ).map( site => site.group.id ) ).toEqual( [ 'a', 'b' ] );
            const left = earnedTime.removeSameSites( groups, [ 'www.youtube.com' ] );
            expect( left.map( group => group.spendSites ) ).toEqual( [ [], [ 'youtube.com/watch' ] ] );
        } );
    } );

    describe( 'resolveSite: the most specific rule decides', () => {
        const fun = makeGroup( { id: 'fun', name: 'Fun', spendSites: [ 'youtube.com/watch' ], earnSites: [ 'linkedin.com/learning' ] } );

        it( 'keeps a hard block and a Spend site on different parts of a site', () => {
            const blocked = [ 'youtube.com/shorts' ];
            expect( earnedTime.resolveSite( 'https://www.youtube.com/shorts/abc', [ fun ], blocked ).role ).toBe( 'block' );
            expect( earnedTime.findSiteGroups( 'https://www.youtube.com/watch?v=1', [ fun ], blocked ).role ).toBe( 'spend' );
        } );

        it( 'lets a narrower Spend site carve pages out of a wider hard block', () => {
            const blocked = [ 'youtube.com' ];
            expect( earnedTime.findSiteGroups( 'https://www.youtube.com/watch?v=1', [ fun ], blocked ) ).toEqual( { role: 'spend', groups: [ fun ] } );
            expect( earnedTime.findSiteGroups( 'https://www.youtube.com/feed', [ fun ], blocked ) ).toBeNull();
            expect( earnedTime.resolveSite( 'https://www.youtube.com/feed', [ fun ], blocked ) ).toEqual(
                { role: 'block', blockEntries: [ 'youtube.com' ], groups: [] }
            );
        } );

        it( 'lets a narrower hard block win inside a wider Spend site', () => {
            const wide = makeGroup( { spendSites: [ 'youtube.com' ] } );
            expect( earnedTime.findSiteGroups( 'https://youtube.com/shorts/x', [ wide ], [ 'youtube.com/shorts' ] ) ).toBeNull();
            expect( earnedTime.findSiteGroups( 'https://youtube.com/watch', [ wide ], [ 'youtube.com/shorts' ] ).role ).toBe( 'spend' );
        } );

        it( 'covers subdomains and prefers the longer hostname', () => {
            const groups = [ makeGroup( { id: 'a', spendSites: [ 'google.com' ], earnSites: [ 'scholar.google.com' ] } ) ];
            expect( earnedTime.findSiteGroups( 'https://scholar.google.com/x', groups ).role ).toBe( 'earn' );
            expect( earnedTime.findSiteGroups( 'https://mail.google.com/x', groups ).role ).toBe( 'spend' );
        } );

        it( 'applies the same rule to Earn and Spend sites in different groups', () => {
            const groups = [
                makeGroup( { id: 'a', spendSites: [ 'linkedin.com' ] } ),
                makeGroup( { id: 'b', earnSites: [ 'linkedin.com/learning' ] } )
            ];
            expect( earnedTime.findSiteGroups( 'https://www.linkedin.com/learning/course', groups ) ).toEqual( { role: 'earn', groups: [ groups[ 1 ] ] } );
            expect( earnedTime.findSiteGroups( 'https://www.linkedin.com/feed', groups ) ).toEqual( { role: 'spend', groups: [ groups[ 0 ] ] } );
        } );

        it( 'returns every group with the most specific Spend site', () => {
            const groups = [
                makeGroup( { id: 'a', spendSites: [ 'youtube.com' ] } ),
                makeGroup( { id: 'b', spendSites: [ 'youtube.com/watch' ] } ),
                makeGroup( { id: 'c', spendSites: [ 'www.youtube.com/watch' ] } )
            ];
            const found = earnedTime.findSiteGroups( 'https://www.youtube.com/watch?v=1', groups );
            expect( found.groups.map( group => group.id ) ).toEqual( [ 'b', 'c' ] );
        } );

        it( 'hard-blocks when a block and a group site are just as specific', () => {
            const groups = [ makeGroup( { spendSites: [ 'youtube.com' ] } ) ];
            expect( earnedTime.resolveSite( 'https://www.youtube.com/', groups, [ 'www.youtube.com' ] ).role ).toBe( 'block' );
        } );

        it( 'returns null when nothing matches', () => {
            expect( earnedTime.resolveSite( 'https://example.com', [ fun ], [ 'youtube.com' ] ) ).toBeNull();
        } );
    } );

    describe( 'earning', () => {
        it( 'earns at the group rate', () => {
            const group = makeGroup( { earnMinutes: 2, spendMinutes: 1 } );
            const state = earnedTime.earn( earnedTime.readGroupState( {}, 'g1' ), group, 4 * MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( state, group, NOW ) ).toBe( 2 * MINUTE_MS );
            expect( state.lastEarnAt ).toBe( NOW );
        } );

        it( 'counts seconds already reported by another tab once', () => {
            const group = makeGroup();
            const first = earnedTime.earn( earnedTime.readGroupState( {}, 'g1' ), group, 5000, NOW );
            const second = earnedTime.earn( first, group, 5000, NOW + 2000 );
            expect( earnedTime.getBalanceMs( second, group, NOW + 2000 ) ).toBe( 7000 );
        } );

        it( 'stops at the cap', () => {
            const group = makeGroup( { capMinutes: 1 } );
            const state = earnedTime.earn( earnedTime.readGroupState( {}, 'g1' ), group, 5 * MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( state, group, NOW ) ).toBe( MINUTE_MS );
        } );

        it( 'lets earned time expire after the group\u2019s days', () => {
            const group = makeGroup( { expiryDays: 1 } );
            const state = earnedTime.earn( earnedTime.readGroupState( {}, 'g1' ), group, MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( state, group, NOW + DAY_MS - 60 * MINUTE_MS ) ).toBe( MINUTE_MS );
            expect( earnedTime.getBalanceMs( state, group, NOW + DAY_MS ) ).toBe( 0 );
        } );

        it( 'raises a balance below zero through zero, and closes an open loan at the first earning', () => {
            const group = makeGroup();
            const owing = stateWith( [], { owedMs: 3 * MINUTE_MS, loanMs: 5 * MINUTE_MS } );
            expect( earnedTime.getBalanceMs( owing, group, NOW ) ).toBe( -3 * MINUTE_MS );
            const first = earnedTime.earn( owing, group, MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( first, group, NOW ) ).toBe( -2 * MINUTE_MS );
            expect( first.loanMs ).toBe( 0 );
            expect( earnedTime.getSpendableMs( first, group, NOW ) ).toBe( 0 );
            const back = earnedTime.earn( first, group, 5 * MINUTE_MS, NOW + 5 * MINUTE_MS );
            expect( earnedTime.getBalanceMs( back, group, NOW + 5 * MINUTE_MS ) ).toBe( 3 * MINUTE_MS );
            expect( back.owedMs ).toBe( 0 );
        } );

        it( 'keeps an open loan when earning at zero, since nothing is owed yet', () => {
            const group = makeGroup();
            const earned = earnedTime.earn( stateWith( [], { loanMs: 5 * MINUTE_MS } ), group, MINUTE_MS, NOW );
            expect( earned.loanMs ).toBe( 5 * MINUTE_MS );
            expect( earnedTime.getSpendableMs( earned, group, NOW ) ).toBe( 6 * MINUTE_MS );
        } );

        it( 'caps only the time above zero', () => {
            const group = makeGroup( { capMinutes: 1 } );
            const state = earnedTime.earn( stateWith( [], { owedMs: 3 * MINUTE_MS } ), group, 10 * MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( state, group, NOW ) ).toBe( MINUTE_MS );
        } );

        it( 'never lets time below zero expire', () => {
            const group = makeGroup( { expiryDays: 1 } );
            const state = stateWith( [], { owedMs: 3 * MINUTE_MS } );
            expect( earnedTime.getBalanceMs( state, group, NOW + 30 * DAY_MS ) ).toBe( -3 * MINUTE_MS );
        } );

        it( 'takes back the newest earnings first', () => {
            const state = earnedTime.unearn( stateWith( [ [ 1, 5000 ], [ 2, 3000 ] ] ), 4000 );
            expect( state.buckets ).toEqual( [ [ 1, 4000 ] ] );
        } );

        it( 'measures how much of a report overlaps spending', () => {
            expect( earnedTime.getOverlapMs( [ 10, 20 ], [ [ 0, 12 ], [ 18, 30 ] ] ) ).toBe( 4 );
        } );
    } );

    describe( 'spending', () => {
        it( 'uses the time that expires soonest first, across groups', () => {
            const hour = 60 * MINUTE_MS;
            const shortLived = makeGroup( { id: 'a', expiryDays: 1 } );
            const longLived = makeGroup( { id: 'b', expiryDays: 7 } );
            const items = [
                { group: longLived, state: stateWith( [ [ NOW - 2 * hour, 5 * MINUTE_MS ] ] ) },
                { group: shortLived, state: stateWith( [ [ NOW - hour, 2 * MINUTE_MS ] ] ) }
            ];
            const [ long, short ] = earnedTime.spend( items, 3 * MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( short, shortLived, NOW ) ).toBe( 0 );
            expect( earnedTime.getBalanceMs( long, longLived, NOW ) ).toBe( 4 * MINUTE_MS );
            expect( long.lastSpendAt ).toBe( NOW );
            expect( short.lastSpendAt ).toBe( NOW );
        } );

        it( 'never goes below zero without an open loan', () => {
            const group = makeGroup();
            const [ state ] = earnedTime.spend( [ { group, state: stateWith( [ [ NOW, 1000 ] ] ) } ], 5000, NOW );
            expect( earnedTime.getBalanceMs( state, group, NOW ) ).toBe( 0 );
        } );

        it( 'goes below zero on an open loan, down to its amount', () => {
            const group = makeGroup();
            const [ state ] = earnedTime.spend( [ { group, state: stateWith( [ [ NOW, 1000 ] ], { loanMs: 5000 } ) } ], 9000, NOW );
            expect( earnedTime.getBalanceMs( state, group, NOW ) ).toBe( -5000 );
            expect( earnedTime.getSpendableMs( state, group, NOW ) ).toBe( 0 );
        } );

        it( 'spends every group\u2019s time above zero before any loan', () => {
            const lender = makeGroup( { id: 'a' } );
            const other = makeGroup( { id: 'b' } );
            const [ lent, kept ] = earnedTime.spend( [
                { group: lender, state: stateWith( [], { loanMs: 5 * MINUTE_MS } ) },
                { group: other, state: stateWith( [ [ NOW, MINUTE_MS ] ] ) }
            ], 2 * MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( kept, other, NOW ) ).toBe( 0 );
            expect( earnedTime.getBalanceMs( lent, lender, NOW ) ).toBe( -MINUTE_MS );
        } );

        it( 'counts seconds once when two tabs spend', () => {
            const group = makeGroup();
            const [ first ] = earnedTime.spend( [ { group, state: stateWith( [ [ NOW, 60000 ] ] ) } ], 5000, NOW );
            const [ second ] = earnedTime.spend( [ { group, state: first } ], 5000, NOW + 1000 );
            expect( earnedTime.getBalanceMs( second, group, NOW + 1000 ) ).toBe( 54000 );
        } );
    } );

    describe( 'borrowing', () => {
        const group = makeGroup();

        it( 'lends 5 or 10 mins only at exactly 0:00 with no loan, and adds no time', () => {
            const empty = earnedTime.readGroupState( {}, 'g1' );
            expect( earnedTime.getBorrowMinutes( empty, group, NOW ) ).toEqual( [ 5, 10 ] );
            const lent = earnedTime.borrow( empty, 10 );
            expect( lent.loanMs ).toBe( 10 * MINUTE_MS );
            expect( earnedTime.getBalanceMs( lent, group, NOW ) ).toBe( 0 );
            expect( earnedTime.getSpendableMs( lent, group, NOW ) ).toBe( 10 * MINUTE_MS );
            expect( earnedTime.getBorrowMinutes( lent, group, NOW ) ).toEqual( [] );
        } );

        it( 'never lends with time above zero', () => {
            expect( earnedTime.getBorrowMinutes( stateWith( [ [ NOW, 1000 ] ] ), group, NOW ) ).toEqual( [] );
        } );

        it( 'tops a used-up 5 mins loan up by 5, to \u221210:00 at most, until it is being paid back', () => {
            const [ usedUp ] = earnedTime.spend( [ { group, state: earnedTime.borrow( stateWith( [] ), 5 ) } ], 5 * MINUTE_MS, NOW );
            expect( earnedTime.getBalanceMs( usedUp, group, NOW ) ).toBe( -5 * MINUTE_MS );
            expect( earnedTime.getBorrowMinutes( usedUp, group, NOW ) ).toEqual( [ 5 ] );
            const [ atMost ] = earnedTime.spend( [ { group, state: earnedTime.borrow( usedUp, 5 ) } ], 5 * MINUTE_MS, NOW + 5 * MINUTE_MS );
            expect( earnedTime.getBalanceMs( atMost, group, NOW ) ).toBe( -10 * MINUTE_MS );
            expect( earnedTime.getBorrowMinutes( atMost, group, NOW ) ).toEqual( [] );
            const repaying = earnedTime.earn( usedUp, group, 1000, NOW + MINUTE_MS );
            expect( earnedTime.getBorrowMinutes( repaying, group, NOW ) ).toEqual( [] );
        } );

        it( 'lends nothing while owing, until back to 0:00', () => {
            const owing = stateWith( [], { owedMs: 2000 } );
            expect( earnedTime.getBorrowMinutes( owing, group, NOW ) ).toEqual( [] );
            expect( earnedTime.getBorrowMinutes( earnedTime.earn( owing, group, 2000, NOW ), group, NOW ) ).toEqual( [ 5, 10 ] );
        } );
    } );

    describe( 'migrating', () => {
        const group = makeGroup( { expiryDays: 7 } );
        const hour = 60 * MINUTE_MS;

        it( 'turns time and a debt into one figure, taking the debt from the time that expires soonest', () => {
            const saved = { buckets: [ [ NOW - 2 * hour, 15000 ], [ NOW - hour, 250000 ] ], debtMs: 26000, lastEarnAt: 5 };
            const migrated = earnedTime.migrateGroupState( saved, group, NOW );
            expect( migrated ).toEqual( { buckets: [ [ NOW - hour, 239000 ] ], owedMs: 0, loanMs: 0, lastEarnAt: 5 } );
            expect( earnedTime.getBalanceMs( earnedTime.readGroupState( { g: migrated }, 'g' ), group, NOW ) ).toBe( 239000 );
        } );

        it( 'keeps what the time can\u2019t cover as owed, on a closed loan', () => {
            const migrated = earnedTime.migrateGroupState( { buckets: [ [ NOW, 60000 ] ], debtMs: 240000 }, group, NOW );
            const state = earnedTime.readGroupState( { g: migrated }, 'g' );
            expect( earnedTime.getBalanceMs( state, group, NOW ) ).toBe( -180000 );
            expect( earnedTime.getSpendableMs( state, group, NOW ) ).toBe( 0 );
            expect( earnedTime.getBorrowMinutes( state, group, NOW ) ).toEqual( [] );
        } );

        it( 'leaves balances that are already one figure alone', () => {
            const saved = { buckets: [ [ NOW, 1000 ] ], owedMs: 0, loanMs: 0 };
            expect( earnedTime.migrateGroupState( saved, group, NOW ) ).toBe( saved );
        } );
    } );

    describe( 'isWeakerGroup', () => {
        const before = makeGroup( { earnSites: [ 'a.com' ], spendSites: [ 'b.com' ] } );

        it.each( [
            [ 'removing a Spend site', { spendSites: [] } ],
            [ 'adding an Earn site', { earnSites: [ 'a.com', 'c.com' ] } ],
            [ 'a better rate', { spendMinutes: 20 } ],
            [ 'a larger cap', { capMinutes: 200 } ],
            [ 'a longer expiry', { expiryDays: 30 } ]
        ] )( 'treats %s as weaker', ( _, change ) => {
            expect( earnedTime.isWeakerGroup( { ...before, ...change }, before ) ).toBe( true );
        } );

        it.each( [
            [ 'adding a Spend site', { spendSites: [ 'b.com', 'c.com' ] } ],
            [ 'removing an Earn site', { earnSites: [] } ],
            [ 'a worse rate', { earnMinutes: 20 } ],
            [ 'renaming', { name: 'New' } ]
        ] )( 'applies %s at once', ( _, change ) => {
            expect( earnedTime.isWeakerGroup( { ...before, ...change }, before ) ).toBe( false );
        } );

        it( 'applies a new group at once', () => {
            expect( earnedTime.isWeakerGroup( before, null ) ).toBe( false );
        } );
    } );

    describe( 'words', () => {
        it( 'formats balances and rates', () => {
            expect( earnedTime.formatBalance( 65000 ) ).toBe( '1:05' );
            expect( earnedTime.formatBalance( 3 * 3600000 + 61000 ) ).toBe( '3:01:01' );
            expect( earnedTime.formatBalance( -5 ) ).toBe( '0:00' );
            expect( earnedTime.formatMinutes( 90 ) ).toBe( '1 hr 30 mins' );
            expect( [ 874000, 360000, -360000, 45000, 0, 400, 3600000 + 65000, 2 * 3600000 ].map( earnedTime.formatDurationWords ) )
                .toEqual( [ '14 mins 34 secs', '6 mins', '6 mins', '45 secs', '0 mins', '0 mins', '1 hr 1 min 5 secs', '2 hrs' ] );
            expect( earnedTime.describeRate( makeGroup( { earnMinutes: 2, spendMinutes: 1 } ) ) ).toBe( '2 mins on Earn sites earns 1 min' );
        } );

        it( 'writes every duration in words with short units, singular only for exactly 1', () => {
            expect( [ 9305000, 3661000, 3605000, 60000, 1000 ].map( earnedTime.formatDurationWords ) )
                .toEqual( [ '2 hrs 35 mins 5 secs', '1 hr 1 min 1 sec', '1 hr 5 secs', '1 min', '1 sec' ] );
            expect( earnedTime.getDurationParts( 3661000 ) ).toEqual( [
                { value: 1, unit: 'hr' }, { value: 1, unit: 'min' }, { value: 1, unit: 'sec' }
            ] );
            expect( [ earnedTime.formatSeconds( 90 ), earnedTime.formatMinutes( 150 ) ] ).toEqual( [ '1 min 30 secs', '2 hrs 30 mins' ] );
            expect( [ [ 'hours', 1 ], [ 'hours', 0.5 ], [ 'minutes', 0 ], [ 'seconds', 2 ] ].map( pair => earnedTime.nameDurationUnit( ...pair ) ) )
                .toEqual( [ 'hr', 'hrs', 'mins', 'secs' ] );
        } );

        it( 'reads a balance as a word and an amount, as the group headers and the spend question show it', () => {
            expect( [ earnedTime.describeBalanceWords( 874000 ), earnedTime.describeBalanceWords( -120000, { isBorrowing: true } ),
                earnedTime.describeBalanceWords( -360000 ) ] ).toEqual( [
                { word: 'Earned', amount: '14 mins 34 secs', tone: null },
                { word: 'Borrowed', amount: '2 mins', tone: 'borrowed' },
                { word: 'Owes', amount: '6 mins', tone: 'owed' }
            ] );
        } );

        it( 'writes a balance below zero with a minus sign', () => {
            expect( earnedTime.formatSignedBalance( -252000 ) ).toBe( '\u22124:12' );
            expect( earnedTime.formatSignedBalance( -999 ) ).toBe( '0:00' );
            expect( earnedTime.formatSignedBalance( 5000 ) ).toBe( '0:05' );
            expect( [ -1000, -999, 0, 1000 ].map( earnedTime.isOwing ) ).toEqual( [ true, false, false, false ] );
        } );
    } );

    describe( 'rates', () => {
        it( 'should read minutes to spend per minute earned as whole minutes', () => {
            expect( earnedTime.parseRateFactor( '1' ) ).toEqual( { earnMinutes: 1, spendMinutes: 1 } );
            expect( earnedTime.parseRateFactor( '0.5' ) ).toEqual( { earnMinutes: 2, spendMinutes: 1 } );
            expect( earnedTime.parseRateFactor( '\u00d70.5' ) ).toEqual( { earnMinutes: 2, spendMinutes: 1 } );
            expect( earnedTime.parseRateFactor( 'x2' ) ).toEqual( { earnMinutes: 1, spendMinutes: 2 } );
            expect( earnedTime.parseRateFactor( ' .25 ' ) ).toEqual( { earnMinutes: 4, spendMinutes: 1 } );
            expect( earnedTime.parseRateFactor( '1.5' ) ).toEqual( { earnMinutes: 2, spendMinutes: 3 } );
            expect( earnedTime.parseRateFactor( '0.05' ) ).toEqual( { earnMinutes: 20, spendMinutes: 1 } );
            expect( earnedTime.parseRateFactor( '10' ) ).toEqual( { earnMinutes: 1, spendMinutes: 10 } );
        } );

        it( 'should refuse what isn\u2019t a number within the limits', () => {
            [ '', '.', 'fast', '0', '-1', '0.04', '10.5', '2:1', '0.333', '1e1' ].forEach( text => {
                expect( earnedTime.parseRateFactor( text ) ).toBeNull();
            } );
        } );

        it( 'should show any saved ratio as minutes to spend per minute earned', () => {
            expect( earnedTime.formatRateFactor( makeGroup( { earnMinutes: 10, spendMinutes: 10 } ) ) ).toBe( '1' );
            expect( earnedTime.formatRateFactor( makeGroup( { earnMinutes: 4, spendMinutes: 2 } ) ) ).toBe( '0.5' );
            expect( earnedTime.formatRateFactor( makeGroup( { earnMinutes: 3, spendMinutes: 1 } ) ) ).toBe( '0.33' );
            expect( earnedTime.formatRateFactor( makeGroup( { earnMinutes: 1, spendMinutes: 2 } ) ) ).toBe( '2' );
        } );
    } );
} );
