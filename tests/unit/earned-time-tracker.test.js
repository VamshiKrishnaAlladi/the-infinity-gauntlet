require( '../../src/utils/tool-state' );
require( '../../src/utils/site-rules' );
require( '../../src/utils/earned-time' );
const { createTracker, isActive, describeWarning, IDLE_AFTER_MS } = require( '../../src/earned-time-tracker' );

const SETTINGS = {
    earnedTimeGroups: [ { id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] } ],
    blockedUrls: [ 'youtube.com' ]
};

function makeMedia( overrides = {} ) {
    return { paused: false, ended: false, readyState: 4, muted: false, volume: 1, ...overrides };
}

function makeWindow( { href = 'https://learn.example/course', visible = true, focused = true, media = [], miniPlayerMedia = null } = {} ) {
    const listeners = {};
    return {
        location: { href },
        document: {
            visibilityState: visible ? 'visible' : 'hidden',
            hasFocus: () => focused,
            querySelectorAll: selector => media.filter( item => selector.includes( item.kind || 'video' ) ),
            pictureInPictureElement: null,
            getElementById: () => null,
            createElement: tag => document.createElement( tag ),
            body: document.body
        },
        documentPictureInPicture: miniPlayerMedia
            ? { window: { closed: false, document: { querySelectorAll: () => [ miniPlayerMedia ] } } }
            : undefined,
        addEventListener: ( type, listener ) => { listeners[ type ] = listener; },
        removeEventListener: type => { delete listeners[ type ]; },
        listeners
    };
}

describe( 'Earned time tracker', () => {
    describe( 'isActive', () => {
        const now = 1000000;

        it( 'counts a page in front that was used recently', () => {
            expect( isActive( { win: makeWindow(), now, lastInputAt: now - 1000, role: 'earn' } ) ).toBe( true );
        } );

        it( 'stops counting after two minutes without input', () => {
            expect( isActive( { win: makeWindow(), now, lastInputAt: now - IDLE_AFTER_MS, role: 'earn' } ) ).toBe( false );
        } );

        it( 'keeps counting while a video plays in front, without input', () => {
            const win = makeWindow( { media: [ makeMedia() ] } );
            expect( isActive( { win, now, lastInputAt: 0, role: 'earn' } ) ).toBe( true );
        } );

        it.each( [
            [ 'a hidden tab', { visible: false } ],
            [ 'a window without focus', { focused: false } ]
        ] )( 'doesn\u2019t count %s', ( _, options ) => {
            expect( isActive( { win: makeWindow( options ), now, lastInputAt: now, role: 'earn' } ) ).toBe( false );
        } );

        it( 'counts a video in the mini player from a tab in the back', () => {
            const win = makeWindow( { visible: false, focused: false, miniPlayerMedia: makeMedia() } );
            expect( isActive( { win, now, lastInputAt: 0, role: 'earn' } ) ).toBe( true );
        } );

        it( 'counts sound on a Spend site in a tab in the back, but not on an Earn site', () => {
            const win = makeWindow( { visible: false, focused: false, media: [ makeMedia( { kind: 'audio' } ) ] } );
            expect( isActive( { win, now, lastInputAt: 0, role: 'spend' } ) ).toBe( true );
            expect( isActive( { win, now, lastInputAt: 0, role: 'earn' } ) ).toBe( false );
        } );

        it( 'doesn\u2019t count muted or paused media in the back', () => {
            const media = [ makeMedia( { muted: true } ), makeMedia( { paused: true } ) ];
            const win = makeWindow( { visible: false, focused: false, media } );
            expect( isActive( { win, now, lastInputAt: 0, role: 'spend' } ) ).toBe( false );
        } );
    } );

    describe( 'describeWarning', () => {
        it( 'shows the combined time', () => {
            expect( describeWarning( 59000, [ { name: 'Fun', balanceMs: 59000 } ] ) ).toBe( '0:59 of earned time left on this site.' );
        } );

        it( 'adds each group when there are several', () => {
            expect( describeWarning( 50000, [ { name: 'A', balanceMs: 20000 }, { name: 'B', balanceMs: 30000 }, { name: 'C', balanceMs: 0 } ] ) )
                .toBe( '0:50 of earned time left on this site. A 0:20, B 0:30.' );
        } );
    } );

    describe( 'createTracker', () => {
        let now;
        let send;

        beforeEach( () => {
            jest.useFakeTimers();
            now = 0;
            send = jest.fn().mockResolvedValue( { success: true, remainingMs: null } );
        } );

        afterEach( () => {
            jest.useRealTimers();
            document.body.replaceChildren();
        } );

        function track( win ) {
            const tracker = createTracker( { win, clock: () => now, send } );
            tracker.follow( SETTINGS );
            return tracker;
        }

        function tick( seconds, tracker ) {
            const results = [];
            for ( let step = 0; step < seconds; step++ ) {
                now += 1000;
                results.push( tracker.check() );
            }
            return Promise.all( results );
        }

        it( 'reports active time on an Earn site every five seconds', async () => {
            const tracker = track( makeWindow() );
            await tick( 5, tracker );
            expect( send ).toHaveBeenCalledWith( { type: 'recordActivity', url: 'https://learn.example/course', activeMs: 5000 } );
            tracker.stop();
        } );

        it( 'reports nothing on a page that is hard-blocked by a more specific rule', async () => {
            const tracker = track( makeWindow( { href: 'https://www.youtube.com/shorts/1' } ) );
            await tick( 10, tracker );
            expect( send ).not.toHaveBeenCalled();
            tracker.stop();
        } );

        it( 'reports nothing without groups, or with blocking off', () => {
            const tracker = createTracker( { win: makeWindow(), clock: () => now, send } );
            tracker.follow( { ...SETTINGS, earnedTimeGroups: [] } );
            tracker.follow( { ...SETTINGS, 'toolEnabled:blocking': false } );
            jest.advanceTimersByTime( 10000 );
            expect( send ).not.toHaveBeenCalled();
        } );

        it( 'leaves out time the computer was asleep', async () => {
            const win = makeWindow();
            const tracker = track( win );
            now += 60 * 60 * 1000;
            win.listeners.pointerdown();
            await tick( 1, tracker );
            expect( send ).toHaveBeenCalledWith( expect.objectContaining( { activeMs: 2000 } ) );
            tracker.stop();
        } );

        it( 'reports every second near the end and warns once with about a minute left', async () => {
            send.mockResolvedValue( { success: true, remainingMs: 8000, groups: [ { name: 'Fun', balanceMs: 8000 } ] } );
            const win = makeWindow( { href: 'https://www.youtube.com/watch?v=1' } );
            const tracker = track( win );
            await tick( 5, tracker );
            expect( send ).toHaveBeenCalledTimes( 1 );
            await tick( 2, tracker );
            expect( send ).toHaveBeenCalledTimes( 3 );
            expect( document.body.querySelectorAll( '#infinity-gauntlet-earned-time-notice' ) ).toHaveLength( 1 );
            tracker.stop();
        } );
    } );
} );
