require( '../../src/utils/tool-state' );
require( '../../src/utils/site-rules' );
require( '../../src/utils/earned-time' );
const { createTracker, getActivity, describeWarning, describeIndicator, IDLE_AFTER_MS } = require( '../../src/earned-time-tracker' );

const SETTINGS = {
    earnedTimeGroups: [ { id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ] } ],
    blockedUrls: [ 'youtube.com' ]
};
const EARN_ANSWER = { success: true, role: 'earn', remainingMs: null, balanceMs: 60000, groups: [ { name: 'Fun', balanceMs: 60000 } ], rate: 0.5 };

function makeMedia( overrides = {} ) {
    return { paused: false, ended: false, readyState: 4, muted: false, volume: 1, ...overrides };
}

function makeWindow( { href = 'https://learn.example/course', visible = true, focused = true, media = [], miniPlayerMedia = null } = {} ) {
    const listeners = {};
    const doc = {
        visibilityState: visible ? 'visible' : 'hidden',
        hasFocus: () => focused,
        querySelectorAll: selector => media.filter( item => selector.includes( item.kind || 'video' ) ),
        pictureInPictureElement: null,
        createElement: tag => document.createElement( tag ),
        body: document.body,
        addEventListener: ( type, listener ) => { listeners[ `document:${type}` ] = listener; },
        removeEventListener: type => { delete listeners[ `document:${type}` ]; }
    };
    return {
        location: { href },
        document: doc,
        documentPictureInPicture: miniPlayerMedia
            ? { window: { closed: false, document: { querySelectorAll: () => [ miniPlayerMedia ] } } }
            : undefined,
        addEventListener: ( type, listener ) => { listeners[ type ] = listener; },
        removeEventListener: type => { delete listeners[ type ]; },
        listeners
    };
}

describe( 'Earned time tracker', () => {
    describe( 'getActivity', () => {
        const now = 1000000;

        it( 'counts a page in front that was used recently', () => {
            expect( getActivity( { win: makeWindow(), now, lastInputAt: now - 1000 } ) ).toBe( 'front' );
        } );

        it( 'stops counting a minute after the last input', () => {
            expect( IDLE_AFTER_MS ).toBe( 60000 );
            expect( getActivity( { win: makeWindow(), now, lastInputAt: now - IDLE_AFTER_MS } ) ).toBeNull();
        } );

        it( 'keeps counting while a video plays in front, without input', () => {
            expect( getActivity( { win: makeWindow( { media: [ makeMedia() ] } ), now, lastInputAt: 0 } ) ).toBe( 'front' );
        } );

        it.each( [
            [ 'a hidden tab', { visible: false } ],
            [ 'a window without focus', { focused: false } ]
        ] )( 'doesn\u2019t count %s', ( _, options ) => {
            expect( getActivity( { win: makeWindow( options ), now, lastInputAt: now } ) ).toBeNull();
        } );

        it( 'counts a video in the mini player from a tab in the back', () => {
            const win = makeWindow( { visible: false, focused: false, miniPlayerMedia: makeMedia() } );
            expect( getActivity( { win, now, lastInputAt: 0 } ) ).toBe( 'mini' );
        } );

        it( 'doesn\u2019t count sound from a tab in the back', () => {
            const win = makeWindow( { visible: false, focused: false, media: [ makeMedia( { kind: 'audio' } ), makeMedia() ] } );
            expect( getActivity( { win, now, lastInputAt: now } ) ).toBeNull();
        } );
    } );

    describe( 'words', () => {
        it( 'warns with the combined time and each group', () => {
            expect( describeWarning( 59000, [ { name: 'Fun', balanceMs: 59000 } ] ) ).toBe( '0:59 of earned time left on this site.' );
            expect( describeWarning( 50000, [ { name: 'A', balanceMs: 20000 }, { name: 'B', balanceMs: 30000 }, { name: 'C', balanceMs: 0 } ] ) )
                .toBe( '0:50 of earned time left on this site. A 0:20, B 0:30.' );
        } );

        it( 'describes an Earn site', () => {
            const groups = [ { name: 'Fun', balanceMs: 0 } ];
            expect( describeIndicator( { role: 'earn', balanceMs: 75000, groups, isCounting: true } ) )
                .toEqual( { state: 'earning', time: '1:15', label: 'Earning \u00b7 Fun' } );
            expect( describeIndicator( { role: 'earn', balanceMs: 75000, groups, isCounting: false } ).label ).toBe( 'Paused \u00b7 Fun' );
        } );

        it( 'describes a Spend site, with each group when there are several', () => {
            const groups = [ { name: 'A', balanceMs: 60000 }, { name: 'B', balanceMs: 30000 } ];
            expect( describeIndicator( { role: 'spend', balanceMs: 90000, groups, isCounting: true } ) )
                .toEqual( { state: 'spending', time: '1:30', label: 'left \u00b7 A 1:00, B 0:30' } );
            expect( describeIndicator( { role: 'spend', balanceMs: 50000, groups, isCounting: true, isWarning: true } ) )
                .toMatchObject( { state: 'warning', label: 'About a minute left \u00b7 A 1:00, B 0:30' } );
        } );
    } );

    describe( 'createTracker', () => {
        let now;
        let send;
        let saved;
        const storage = {
            sync: { get: async () => SETTINGS },
            local: { get: async () => saved, set: async changes => { Object.assign( saved, changes ); } }
        };

        beforeEach( () => {
            jest.useFakeTimers();
            const attachShadow = Element.prototype.attachShadow;
            jest.spyOn( Element.prototype, 'attachShadow' ).mockImplementation( function() {
                return attachShadow.call( this, { mode: 'open' } );
            } );
            now = 0;
            saved = {};
            send = jest.fn().mockResolvedValue( EARN_ANSWER );
        } );

        afterEach( () => {
            jest.useRealTimers();
            jest.restoreAllMocks();
            document.body.replaceChildren();
        } );

        async function track( win ) {
            const tracker = createTracker( { win, clock: () => now, send, storage } );
            await tracker.load();
            return tracker;
        }

        async function tick( seconds, tracker ) {
            for ( let step = 0; step < seconds; step++ ) {
                now += 1000;
                await tracker.check();
            }
        }

        const reports = () => send.mock.calls.map( ( [ message ] ) => [ message.activeMs, message.miniPlayerMs ] );
        const indicator = () => document.getElementById( 'infinity-gauntlet-earned-time' );
        const pill = () => indicator().shadowRoot.querySelector( 'button' );

        it( 'reads the balance at once, then reports time in front every five seconds', async () => {
            const tracker = await track( makeWindow() );
            await tick( 6, tracker );
            expect( reports() ).toEqual( [ [ 1000, 0 ], [ 5000, 0 ] ] );
            expect( send ).toHaveBeenCalledWith( expect.objectContaining( { type: 'recordActivity', url: 'https://learn.example/course' } ) );
            tracker.stop();
        } );

        it( 'reports mini player time apart from time in front', async () => {
            const tracker = await track( makeWindow( { visible: false, focused: false, miniPlayerMedia: makeMedia() } ) );
            await tick( 6, tracker );
            expect( reports() ).toEqual( [ [ 1000, 1000 ], [ 5000, 5000 ] ] );
            tracker.stop();
        } );

        it( 'reports at once when the page goes to the back', async () => {
            const win = makeWindow();
            const tracker = await track( win );
            await tick( 3, tracker );
            win.listeners.blur();
            await Promise.resolve();
            expect( reports() ).toEqual( [ [ 1000, 0 ], [ 2000, 0 ] ] );
            tracker.stop();
        } );

        it( 'reports nothing on a page that a more specific rule hard-blocks', async () => {
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/shorts/1' } ) );
            await tick( 10, tracker );
            expect( send ).not.toHaveBeenCalled();
            tracker.stop();
        } );

        it( 'reports nothing without groups, or with blocking off', () => {
            const tracker = createTracker( { win: makeWindow(), clock: () => now, send, storage } );
            tracker.follow( { ...SETTINGS, earnedTimeGroups: [] } );
            tracker.follow( { ...SETTINGS, 'toolEnabled:blocking': false } );
            jest.advanceTimersByTime( 10000 );
            expect( send ).not.toHaveBeenCalled();
        } );

        it( 'leaves out time the computer was asleep', async () => {
            const win = makeWindow();
            const tracker = await track( win );
            await tick( 1, tracker );
            now += 60 * 60 * 1000;
            win.listeners.pointerdown();
            await tick( 1, tracker );
            expect( reports().at( -1 ) ).toEqual( [ 2000, 0 ] );
            tracker.stop();
        } );

        it( 'shows the group balance on an Earn site, growing at the group rate between reports', async () => {
            const tracker = await track( makeWindow() );
            await tick( 1, tracker );
            expect( pill().textContent ).toBe( '1:00Earning \u00b7 Fun' );
            await tick( 4, tracker );
            expect( pill().textContent ).toBe( '1:02Earning \u00b7 Fun' );
            expect( pill().dataset.state ).toBe( 'earning' );
            tracker.stop();
            expect( indicator() ).toBeNull();
        } );

        it( 'says when an Earn site is paused', async () => {
            const tracker = await track( makeWindow( { focused: false } ) );
            await tick( 1, tracker );
            await tick( 1, tracker );
            expect( pill().textContent ).toBe( '1:00Paused \u00b7 Fun' );
            tracker.stop();
        } );

        it( 'counts down on a Spend site and warns with about a minute left', async () => {
            send.mockResolvedValue( { success: true, role: 'spend', remainingMs: 62000, groups: [ { name: 'Fun', balanceMs: 62000 } ] } );
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/watch?v=1' } ) );
            await tick( 1, tracker );
            expect( pill().textContent ).toBe( '1:02left \u00b7 Fun' );
            await tick( 3, tracker );
            expect( pill().textContent ).toBe( '0:59About a minute left \u00b7 Fun' );
            expect( pill().dataset.state ).toBe( 'warning' );
            expect( indicator().shadowRoot.querySelector( '[role="status"]' ).textContent )
                .toBe( 'About a minute left. 1:00 of earned time left on this site.' );
            tracker.stop();
        } );

        it( 'folds when clicked, and remembers it', async () => {
            const tracker = await track( makeWindow() );
            await tick( 1, tracker );
            pill().click();
            expect( pill().dataset.collapsed ).toBe( 'true' );
            expect( saved ).toEqual( { earnedTimeIndicatorCollapsed: true } );
            tracker.handleChange( { earnedTimeIndicatorCollapsed: { newValue: false } }, 'local' );
            expect( pill().dataset.collapsed ).toBe( 'false' );
            tracker.stop();
        } );

        it( 'starts folded when it was folded before', async () => {
            saved = { earnedTimeIndicatorCollapsed: true };
            const tracker = await track( makeWindow() );
            await tick( 1, tracker );
            expect( pill().dataset.collapsed ).toBe( 'true' );
            tracker.stop();
        } );

        it( 'reports every second near the end of a Spend site\u2019s time', async () => {
            send.mockResolvedValue( { success: true, role: 'spend', remainingMs: 8000, groups: [ { name: 'Fun', balanceMs: 8000 } ] } );
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/watch?v=1' } ) );
            await tick( 3, tracker );
            expect( send ).toHaveBeenCalledTimes( 3 );
            tracker.stop();
        } );

        it( 'shows nothing while the worker asks before spending', async () => {
            send.mockResolvedValue( { success: true, role: 'spend', remainingMs: null, isAsking: true } );
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/watch?v=1' } ) );
            await tick( 2, tracker );
            expect( indicator() ).toBeNull();
            tracker.stop();
        } );

        it( 'reads the balance again when another tab changes it, unless it has its own seconds to report', async () => {
            const win = makeWindow( { focused: false } );
            const tracker = await track( win );
            await tick( 1, tracker );
            send.mockClear();
            await tracker.handleChange( { earnedTime: { newValue: {} } }, 'local' );
            expect( reports() ).toEqual( [ [ 0, 0 ] ] );
            tracker.stop();
        } );
    } );
} );
