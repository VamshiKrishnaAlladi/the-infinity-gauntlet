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
        createElementNS: ( namespace, tag ) => document.createElementNS( namespace, tag ),
        body: document.body,
        documentElement: document.documentElement,
        addEventListener: ( type, listener ) => { listeners[ `document:${type}` ] = listener; },
        removeEventListener: type => { delete listeners[ `document:${type}` ]; }
    };
    const win = {
        location: { href, hostname: new URL( href ).hostname },
        document: doc,
        innerWidth: 1000,
        innerHeight: 600,
        MutationObserver: window.MutationObserver,
        documentPictureInPicture: miniPlayerMedia
            ? { window: { closed: false, document: { querySelectorAll: () => [ miniPlayerMedia ] } } }
            : undefined,
        addEventListener: ( type, listener ) => { listeners[ type ] = listener; },
        removeEventListener: type => { delete listeners[ type ]; },
        listeners
    };
    doc.defaultView = win;
    return win;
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

        it( 'counts a lesson that plays in another site\u2019s frame, but not an ordinary canvas', () => {
            const lesson = makeMedia( { kind: 'canvas' } );
            expect( getActivity( { win: makeWindow( { media: [ lesson ] } ), now, lastInputAt: 0 } ) ).toBe( 'front' );
            expect( getActivity( { win: makeWindow( { visible: false, miniPlayerMedia: lesson } ), now, lastInputAt: 0 } ) ).toBe( 'mini' );
            expect( getActivity( { win: makeWindow( { media: [ { kind: 'canvas' } ] } ), now, lastInputAt: 0 } ) ).toBeNull();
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
                .toEqual( { state: 'earning', time: '1:15', tone: null, label: 'Earning \u00b7 Fun' } );
            expect( describeIndicator( { role: 'earn', balanceMs: 75000, groups, isCounting: false } ).label ).toBe( 'Paused \u00b7 Fun' );
        } );

        it( 'describes a Spend site, with each group when there are several', () => {
            const groups = [ { name: 'A', balanceMs: 60000 }, { name: 'B', balanceMs: 30000 } ];
            expect( describeIndicator( { role: 'spend', balanceMs: 90000, groups, isCounting: true } ) )
                .toEqual( { state: 'spending', time: '1:30', tone: null, label: 'left \u00b7 A 1:00, B 0:30' } );
            expect( describeIndicator( { role: 'spend', balanceMs: 50000, groups, isCounting: true, isWarning: true } ) )
                .toMatchObject( { state: 'warning', label: 'About a minute left \u00b7 A 1:00, B 0:30' } );
        } );

        it( 'shows an Earn site below zero as owed, rising through zero', () => {
            const groups = [ { name: 'Fun', balanceMs: -252000, loanMs: 0 } ];
            expect( describeIndicator( { role: 'earn', balanceMs: -252000, groups, isCounting: true } ) )
                .toEqual( { state: 'earning', time: '\u22124:12', tone: 'owed', label: 'Earning \u00b7 Fun \u00b7 owed' } );
            expect( describeIndicator( { role: 'earn', balanceMs: -400, groups, isCounting: true } ) ).toMatchObject( { time: '0:00', tone: null } );
            expect( describeIndicator( { role: 'earn', balanceMs: 5000, groups, isCounting: true } ).time ).toBe( '0:05' );
        } );

        it( 'shows a Spend site below zero as borrowed', () => {
            const groups = [ { name: 'Fun', balanceMs: -90000, loanMs: 300000 } ];
            expect( describeIndicator( { role: 'spend', balanceMs: -90000, groups, isCounting: true } ) )
                .toEqual( { state: 'spending', time: '\u22121:30', tone: 'borrowed', label: 'borrowed \u00b7 Fun' } );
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
            expect( reports() ).toEqual( [ [ 0, 0 ], [ 5000, 0 ] ] );
            expect( send ).toHaveBeenCalledWith( expect.objectContaining( { type: 'recordActivity', url: 'https://learn.example/course' } ) );
            tracker.stop();
        } );

        it( 'reports mini player time apart from time in front', async () => {
            const tracker = await track( makeWindow( { visible: false, focused: false, miniPlayerMedia: makeMedia() } ) );
            await tick( 6, tracker );
            expect( reports() ).toEqual( [ [ 0, 0 ], [ 5000, 5000 ] ] );
            tracker.stop();
        } );

        it( 'reports at once when the page goes to the back', async () => {
            const win = makeWindow();
            const tracker = await track( win );
            await tick( 3, tracker );
            win.listeners.blur();
            await Promise.resolve();
            expect( reports() ).toEqual( [ [ 0, 0 ], [ 3000, 0 ] ] );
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
            expect( reports().at( -1 ) ).toEqual( [ 3000, 0 ] );
            tracker.stop();
        } );

        it( 'shows the group balance on an Earn site, growing at the group rate between reports', async () => {
            const tracker = await track( makeWindow() );
            await tick( 1, tracker );
            expect( pill().textContent ).toBe( '1:00Earning \u00b7 Fun' );
            await tick( 3, tracker );
            expect( pill().textContent ).toBe( '1:02Earning \u00b7 Fun' );
            expect( pill().dataset.state ).toBe( 'earning' );
            tracker.stop();
            expect( indicator() ).toBeNull();
        } );

        it( 'counts an Earn site up from below zero through 0:00, red only while below', async () => {
            send.mockResolvedValue( { ...EARN_ANSWER, balanceMs: -2000, groups: [ { name: 'Fun', balanceMs: -2000, loanMs: 0 } ], rate: 1 } );
            const tracker = await track( makeWindow() );
            await tick( 1, tracker );
            expect( pill().textContent ).toBe( '\u22120:01Earning \u00b7 Fun \u00b7 owed' );
            expect( pill().dataset.tone ).toBe( 'owed' );
            await tick( 3, tracker );
            expect( pill().textContent ).toBe( '0:02Earning \u00b7 Fun' );
            expect( pill().dataset.tone ).toBe( '' );
            tracker.stop();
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
            await Promise.resolve();
            expect( pill().textContent ).toBe( '1:02left \u00b7 Fun' );
            await tick( 3, tracker );
            expect( pill().textContent ).toBe( '0:59About a minute left \u00b7 Fun' );
            expect( pill().dataset.state ).toBe( 'warning' );
            expect( indicator().shadowRoot.querySelector( '[role="status"]' ).textContent )
                .toBe( 'About a minute left. 1:00 of earned time left on this site.' );
            tracker.stop();
        } );

        it( 'counts a Spend site down below zero on a loan, tinted as borrowed', async () => {
            send.mockResolvedValue( { success: true, role: 'spend', remainingMs: 300000, balanceMs: 0, groups: [ { name: 'Fun', balanceMs: 0, loanMs: 300000 } ] } );
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/watch?v=1' } ) );
            await Promise.resolve();
            expect( pill().textContent ).toBe( '0:00left \u00b7 Fun' );
            await tick( 3, tracker );
            expect( pill().textContent ).toBe( '\u22120:03borrowed \u00b7 Fun' );
            expect( pill().dataset.tone ).toBe( 'borrowed' );
            expect( pill().dataset.state ).toBe( 'spending' );
            tracker.stop();
        } );

        it.each( [
            [ 'at 0:00 with no loan', 2000, 0, '0:00left \u00b7 Fun' ],
            [ 'at the loan\u2019s limit', -298000, 300000, '\u22125:00borrowed \u00b7 Fun' ]
        ] )( 'stops counting %s and reports at once, so the tab can be blocked', async ( _, balanceMs, loanMs, shown ) => {
            const answer = spentMs => ( {
                success: true, role: 'spend', remainingMs: 2000 - spentMs, balanceMs: balanceMs - spentMs,
                groups: [ { name: 'Fun', balanceMs: balanceMs - spentMs, loanMs } ]
            } );
            let spentMs = 0;
            send.mockImplementation( async ( { activeMs } ) => {
                spentMs = Math.min( spentMs + activeMs, 2000 );
                return answer( spentMs );
            } );
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/watch?v=1' } ) );
            await tick( 2, tracker );
            send.mockClear();

            const shownEachStep = [];
            for ( let step = 0; step < 6; step++ ) {
                now += 500;
                await tracker.check();
                shownEachStep.push( pill().textContent );
            }

            expect( shownEachStep ).toEqual( Array( 6 ).fill( shown ) );
            expect( reports() ).toEqual( Array( 6 ).fill( [ 500, 0 ] ) );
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

        describe( 'moving it', () => {
            const settle = async () => {
                for ( let step = 0; step < 5; step++ ) await Promise.resolve();
            };
            const pointer = ( type, clientX, clientY ) => {
                const event = new MouseEvent( type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 } );
                Object.defineProperty( event, 'pointerId', { value: 1 } );
                return event;
            };
            const badge = () => indicator().shadowRoot.querySelector( '.badge' );
            const place = () => [ parseFloat( badge().style.left ), parseFloat( badge().style.top ) ];
            const savedPlaces = () => saved.earnedTimeIndicatorPositions;

            async function drag( from, to ) {
                pill().dispatchEvent( pointer( 'pointerdown', ...from ) );
                pill().dispatchEvent( pointer( 'pointermove', ...to ) );
                pill().dispatchEvent( pointer( 'pointerup', ...to ) );
                pill().click();
                await settle();
            }

            beforeEach( () => {
                jest.spyOn( Element.prototype, 'getBoundingClientRect' ).mockReturnValue( { width: 100, height: 28 } );
            } );

            it( 'starts in the bottom-left corner', async () => {
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                expect( place() ).toEqual( [ 12, 560 ] );
                tracker.stop();
            } );

            it( 'follows a drag, keeps its size, and remembers the place for this site', async () => {
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                await drag( [ 50, 580 ], [ 500, 300 ] );
                expect( place()[ 0 ] ).toBeCloseTo( 462, 0 );
                expect( place()[ 1 ] ).toBeCloseTo( 280, 0 );
                expect( pill().dataset.collapsed ).toBe( 'false' );
                expect( savedPlaces() ).toEqual( { 'learn.example': { x: 0.5137, y: 0.4891 } } );
                tracker.stop();
            } );

            it( 'still folds on a click that moves a little', async () => {
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                await drag( [ 50, 580 ], [ 52, 578 ] );
                expect( pill().dataset.collapsed ).toBe( 'true' );
                expect( place() ).toEqual( [ 12, 560 ] );
                expect( savedPlaces() ).toBeUndefined();
                tracker.stop();
            } );

            it( 'stays inside the window when dragged past it or when the window shrinks', async () => {
                const win = makeWindow();
                const tracker = await track( win );
                await tick( 1, tracker );
                await drag( [ 50, 580 ], [ 5000, -500 ] );
                expect( place() ).toEqual( [ 888, 12 ] );
                win.innerWidth = 500;
                win.listeners.resize();
                expect( place() ).toEqual( [ 388, 12 ] );
                tracker.stop();
            } );

            it( 'moves with the arrow keys while focused, further with Shift', async () => {
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                const key = ( name, shiftKey = false ) => pill().dispatchEvent( new KeyboardEvent( 'keydown', { key: name, shiftKey, bubbles: true, cancelable: true } ) );
                key( 'ArrowRight' );
                key( 'ArrowUp', true );
                await settle();
                expect( place()[ 0 ] ).toBeCloseTo( 22, 0 );
                expect( place()[ 1 ] ).toBeCloseTo( 510, 0 );
                expect( savedPlaces()[ 'learn.example' ] ).toBeDefined();
                tracker.stop();
            } );

            it( 'goes back to the corner on a double-click, or when settings reset it', async () => {
                saved = { earnedTimeIndicatorPositions: { 'learn.example': { x: 1, y: 0 }, 'other.example': { x: 0.5, y: 0.5 } } };
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                expect( place() ).toEqual( [ 888, 12 ] );

                pill().dispatchEvent( new MouseEvent( 'dblclick', { bubbles: true } ) );
                await settle();
                expect( place() ).toEqual( [ 12, 560 ] );
                expect( savedPlaces() ).toEqual( { 'other.example': { x: 0.5, y: 0.5 } } );

                tracker.handleChange( { earnedTimeIndicatorPositions: { newValue: { 'learn.example': { x: 1, y: 1 } } } }, 'local' );
                expect( place() ).toEqual( [ 888, 560 ] );
                tracker.handleChange( { earnedTimeIndicatorPositions: { newValue: undefined } }, 'local' );
                expect( place() ).toEqual( [ 12, 560 ] );
                tracker.stop();
            } );

            it( 'stays where it was dragged when the drag ends in what looks like a double-click', async () => {
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                const at = ( event, timeStamp ) => {
                    Object.defineProperty( event, 'timeStamp', { value: timeStamp } );
                    return event;
                };
                pill().dispatchEvent( at( pointer( 'pointerdown', 50, 580 ), 1000 ) );
                pill().dispatchEvent( at( pointer( 'pointermove', 500, 300 ), 1100 ) );
                pill().dispatchEvent( at( pointer( 'pointerup', 500, 300 ), 1200 ) );
                pill().dispatchEvent( at( new MouseEvent( 'dblclick', { bubbles: true } ), 1400 ) );
                await settle();
                expect( place()[ 0 ] ).toBeCloseTo( 462, 0 );
                expect( savedPlaces()[ 'learn.example' ] ).toBeDefined();

                pill().dispatchEvent( at( new MouseEvent( 'dblclick', { bubbles: true } ), 5000 ) );
                await settle();
                expect( place() ).toEqual( [ 12, 560 ] );
                expect( savedPlaces() ).toEqual( {} );
                tracker.stop();
            } );

            it( 'puts the \u00d7 on the side that has room', async () => {
                saved = { earnedTimeIndicatorPositions: { 'learn.example': { x: 1, y: 1 } } };
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                expect( badge().dataset.side ).toBe( 'left' );
                badge().querySelector( '.pill' ).dispatchEvent( new MouseEvent( 'dblclick', { bubbles: true } ) );
                expect( badge().dataset.side ).toBe( 'right' );
                tracker.stop();
            } );
        } );

        describe( 'closing it', () => {
            const closeButton = () => indicator().shadowRoot.querySelector( 'button.close' );
            const VIDEO_PAGE = 'https://www.youtube.com/watch?v=1';

            // Each report spends the seconds it carries, down to the block at 0:00 or at the loan's limit.
            function spendFrom( startMs, { loanMs = 0 } = {} ) {
                let leftMs = startMs;
                send.mockImplementation( async ( { activeMs } ) => {
                    leftMs = Math.max( 0, leftMs - activeMs );
                    const balanceMs = leftMs - loanMs;
                    return { success: true, role: 'spend', remainingMs: leftMs, balanceMs, groups: [ { name: 'Fun', balanceMs, loanMs } ] };
                } );
            }

            it( 'is a labelled button that keyboards can reach, with the close mark', async () => {
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                expect( closeButton().getAttribute( 'aria-label' ) ).toBe( 'Hide the earned time badge until the page is reloaded' );
                expect( closeButton().tabIndex ).toBe( 0 );
                expect( closeButton().querySelector( 'path' ).getAttribute( 'd' ) ).toBe( 'M6.500 6.500l11 11M17.500 6.500l-11 11' );
                tracker.stop();
            } );

            it( 'goes back to the corner, still shown, when the second click of a double-click lands on the \u00d7', async () => {
                jest.spyOn( Element.prototype, 'getBoundingClientRect' ).mockReturnValue( { width: 100, height: 28 } );
                saved = { earnedTimeIndicatorPositions: { 'learn.example': { x: 1, y: 0 } } };
                const tracker = await track( makeWindow() );
                await tick( 1, tracker );
                const at = ( event, timeStamp ) => {
                    Object.defineProperty( event, 'timeStamp', { value: timeStamp } );
                    return event;
                };
                pill().dispatchEvent( at( new MouseEvent( 'click', { bubbles: true } ), 1000 ) );
                closeButton().dispatchEvent( at( new MouseEvent( 'click', { bubbles: true } ), 1200 ) );
                closeButton().dispatchEvent( at( new MouseEvent( 'dblclick', { bubbles: true } ), 1200 ) );
                expect( indicator() ).not.toBeNull();
                expect( indicator().shadowRoot.querySelector( '.badge' ).style.left ).toBe( '12px' );

                closeButton().dispatchEvent( at( new MouseEvent( 'click', { bubbles: true } ), 3000 ) );
                expect( indicator() ).toBeNull();
                tracker.stop();
            } );

            it( 'hides the badge until a reload, even as the site moves between pages, and counts on as before', async () => {
                const win = makeWindow();
                const tracker = await track( win );
                await tick( 1, tracker );
                closeButton().click();
                expect( indicator() ).toBeNull();
                expect( saved ).toEqual( {} );

                win.location.href = 'https://learn.example/next-lesson';
                await tick( 6, tracker );
                expect( indicator() ).toBeNull();
                expect( reports() ).toEqual( [ [ 0, 0 ], [ 2000, 0 ], [ 5000, 0 ] ] );
                tracker.stop();

                const reloaded = await track( win );
                await tick( 1, reloaded );
                expect( pill().textContent ).toBe( '1:00Earning \u00b7 Fun' );
                reloaded.stop();
            } );

            it.each( [
                [ 'before 0:00', {}, '0:59About a minute left \u00b7 Fun' ],
                [ 'before the loan\u2019s limit', { loanMs: 300000 }, '\u22124:01About a minute left \u00b7 Fun' ]
            ] )( 'comes back, unfolded, for the last minute %s, and may be closed again then', async ( _, loan, shown ) => {
                saved = { earnedTimeIndicatorCollapsed: true };
                spendFrom( 75000, loan );
                const tracker = await track( makeWindow( { href: VIDEO_PAGE, media: [ makeMedia() ] } ) );
                await tick( 1, tracker );
                closeButton().click();
                await tick( 10, tracker );
                expect( indicator() ).toBeNull();

                await tick( 5, tracker );
                expect( pill().textContent ).toBe( shown );
                expect( pill().dataset.collapsed ).toBe( 'false' );

                closeButton().click();
                await tick( 30, tracker );
                expect( indicator() ).toBeNull();
                tracker.stop();
            } );

            it( 'stays in place when not closed, and comes back in a later last minute after time is earned back', async () => {
                spendFrom( 50000 );
                const tracker = await track( makeWindow( { href: VIDEO_PAGE, media: [ makeMedia() ] } ) );
                await tick( 1, tracker );
                closeButton().click();
                await tick( 5, tracker );
                expect( indicator() ).toBeNull();

                spendFrom( 200000 );
                await tick( 5, tracker );
                expect( indicator() ).toBeNull();
                spendFrom( 55000 );
                await tick( 5, tracker );
                expect( pill().dataset.state ).toBe( 'warning' );
                tracker.stop();
            } );
        } );

        it( 'reports every second near the end of a Spend site\u2019s time', async () => {
            send.mockResolvedValue( { success: true, role: 'spend', remainingMs: 8000, groups: [ { name: 'Fun', balanceMs: 8000 } ] } );
            const tracker = await track( makeWindow( { href: 'https://www.youtube.com/watch?v=1' } ) );
            await tick( 3, tracker );
            expect( send ).toHaveBeenCalledTimes( 4 );
            tracker.stop();
        } );

        describe( 'asking before spending', () => {
            const ASKING = { success: true, role: 'spend', remainingMs: 754000, groups: [ { name: 'Fun', balanceMs: 754000 } ], isAsking: true };
            const VIDEO_PAGE = 'https://www.youtube.com/watch?v=1';
            const question = () => document.getElementById( 'infinity-gauntlet-spend-question' );
            const part = selector => question().shadowRoot.querySelector( selector );
            const button = label => [ ...question().shadowRoot.querySelectorAll( 'button' ) ].find( element => element.textContent === label );
            const playable = () => ( { ...makeMedia(), pause: jest.fn( function() { this.paused = true; } ), play: jest.fn( async function() { this.paused = false; } ) } );

            // Keys and focus go through the real window, as they do on a page.
            function makePage( options ) {
                const win = makeWindow( { href: VIDEO_PAGE, ...options } );
                const own = { add: win.addEventListener, remove: win.removeEventListener };
                win.addEventListener = ( type, listener, options ) => {
                    own.add( type, listener );
                    window.addEventListener( type, listener, options );
                };
                win.removeEventListener = ( type, listener, options ) => {
                    own.remove( type );
                    window.removeEventListener( type, listener, options );
                };
                return win;
            }

            beforeEach( () => {
                send.mockImplementation( async ( { type } ) => ( type === 'recordActivity' ? ASKING : { success: true } ) );
            } );

            it( 'asks over the page at once, with the time left, and shows no badge', async () => {
                const tracker = await track( makePage() );
                await Promise.resolve();
                expect( question().parentNode ).toBe( document.documentElement );
                expect( part( 'h2' ).textContent ).toBe( 'youtube.com' );
                expect( part( '.time' ).textContent ).toBe( '12 mins 34 secs' );
                expect( [ ...part( '.time' ).querySelectorAll( '.unit' ) ].map( unit => unit.textContent ) ).toEqual( [ ' mins', ' secs' ] );
                expect( part( 'ul' ).hidden ).toBe( true );
                expect( part( '[role="dialog"]' ).getAttribute( 'aria-modal' ) ).toBe( 'true' );
                expect( indicator() ).toBeNull();
                expect( question().shadowRoot.activeElement ).toBe( button( 'Continue' ) );
                tracker.stop();
                expect( question() ).toBeNull();
            } );

            it( 'shows each group when the site is in several', async () => {
                send.mockResolvedValue( { ...ASKING, remainingMs: 90000, groups: [ { name: 'Fun', balanceMs: 60000 }, { name: 'Books', balanceMs: 30000 } ] } );
                const tracker = await track( makePage() );
                await Promise.resolve();
                expect( part( '.time' ).textContent ).toBe( '1 min 30 secs' );
                expect( [ ...question().shadowRoot.querySelectorAll( 'li' ) ].map( item => item.textContent ) ).toEqual( [ 'Fun1 min', 'Books30 secs' ] );
                tracker.stop();
            } );

            it( 'shows borrowed time below zero, with the loan\u2019s limit', async () => {
                send.mockResolvedValue( { ...ASKING, remainingMs: 180000, balanceMs: -120000, groups: [ { name: 'Fun', balanceMs: -120000, loanMs: 300000 } ] } );
                const tracker = await track( makePage() );
                await Promise.resolve();
                expect( part( '.time' ).textContent ).toBe( '2 mins' );
                expect( part( '.time' ).classList.contains( 'borrowed' ) ).toBe( true );
                expect( part( '.time' ).nextElementSibling.textContent ).toBe( 'borrowed \u00b7 limit 5 mins' );
                expect( part( 'ul' ).hidden ).toBe( true );
                tracker.stop();
            } );

            it( 'splits by group, saying which groups owe, as their headers do', async () => {
                send.mockResolvedValue( { ...ASKING, remainingMs: 90000, balanceMs: 60000, groups: [
                    { name: 'Fun', balanceMs: 90000, loanMs: 0 }, { name: 'Books', balanceMs: -30000, loanMs: 0 }
                ] } );
                const tracker = await track( makePage() );
                await Promise.resolve();
                expect( part( '.time' ).textContent ).toBe( '1 min' );
                expect( [ ...question().shadowRoot.querySelectorAll( 'li' ) ].map( item => item.textContent ) ).toEqual( [ 'Fun1 min 30 secs', 'BooksOwes 30 secs' ] );
                expect( question().shadowRoot.querySelector( 'li:last-child b' ).className ).toBe( 'owed' );
                tracker.stop();
            } );

            it( 'holds media until Continue, then plays what it paused and shows the badge', async () => {
                const playing = playable();
                const stopped = { ...playable(), paused: true };
                const win = makePage( { media: [ playing, stopped ] } );
                const tracker = await track( win );
                await Promise.resolve();
                expect( playing.pause ).toHaveBeenCalled();
                const late = playable();
                win.listeners[ 'document:play' ]( { target: late } );
                expect( late.pause ).toHaveBeenCalled();

                send.mockImplementation( async ( { type } ) => ( type === 'recordActivity' ? { ...ASKING, isAsking: undefined } : { success: true } ) );
                button( 'Continue' ).click();
                for ( let step = 0; step < 5; step++ ) await Promise.resolve();
                expect( send ).toHaveBeenCalledWith( { type: 'confirmSpend' } );
                expect( question() ).toBeNull();
                expect( playing.play ).toHaveBeenCalled();
                expect( late.play ).toHaveBeenCalled();
                expect( stopped.play ).not.toHaveBeenCalled();
                expect( indicator() ).not.toBeNull();
                tracker.stop();
            } );

            it( 'holds a lesson playing in another site\u2019s frame through its stand-in, in the page or the mini player', async () => {
                const lesson = { ...playable(), kind: 'canvas' };
                const inMiniPlayer = { ...playable(), kind: 'canvas' };
                const drawing = { kind: 'canvas', paused: undefined };
                const win = makePage( { media: [ lesson, drawing ], miniPlayerMedia: inMiniPlayer } );
                const tracker = await track( win );
                await Promise.resolve();
                expect( lesson.pause ).toHaveBeenCalled();
                expect( inMiniPlayer.pause ).toHaveBeenCalled();

                lesson.paused = false;
                win.listeners[ 'document:play' ]( { target: lesson } );
                expect( lesson.pause ).toHaveBeenCalledTimes( 2 );

                send.mockImplementation( async ( { type } ) => ( type === 'recordActivity' ? { ...ASKING, isAsking: undefined } : { success: true } ) );
                button( 'Continue' ).click();
                for ( let step = 0; step < 5; step++ ) await Promise.resolve();
                expect( lesson.play ).toHaveBeenCalledTimes( 1 );
                expect( inMiniPlayer.play ).toHaveBeenCalledTimes( 1 );
                tracker.stop();
            } );

            it( 'stays when Continue fails', async () => {
                jest.spyOn( console, 'error' ).mockImplementation( () => { } );
                const tracker = await track( makePage() );
                await Promise.resolve();
                send.mockImplementation( async ( { type } ) => ( type === 'confirmSpend' ? { success: false, error: 'No' } : ASKING ) );
                button( 'Continue' ).click();
                for ( let step = 0; step < 5; step++ ) await Promise.resolve();
                expect( question() ).not.toBeNull();
                expect( button( 'Continue' ).disabled ).toBe( false );
                expect( part( '[role="alert"]' ).textContent ).toBe( 'That didn\u2019t work. Try again.' );
                tracker.stop();
            } );

            it( 'goes back with Go back', async () => {
                const tracker = await track( makePage() );
                await Promise.resolve();
                button( 'Go back' ).click();
                await Promise.resolve();
                expect( send ).toHaveBeenCalledWith( { type: 'goBack' } );
                tracker.stop();
            } );

            it( 'comes back when the page removes or hides it', async () => {
                const tracker = await track( makePage() );
                await Promise.resolve();
                const host = question();
                host.remove();
                await Promise.resolve();
                expect( question() ).toBe( host );
                expect( host.shadowRoot.activeElement ).toBe( button( 'Continue' ) );
                host.setAttribute( 'style', 'display: none' );
                host.setAttribute( 'hidden', '' );
                await Promise.resolve();
                expect( host.getAttribute( 'style' ) ).toContain( 'display: block !important' );
                expect( host.hasAttribute( 'hidden' ) ).toBe( false );
                tracker.stop();
            } );

            it( 'keeps keys and focus from the page, ignores Escape, and keeps Tab inside', async () => {
                const tracker = await track( makePage() );
                await Promise.resolve();
                const heard = jest.fn();
                document.addEventListener( 'keydown', heard );
                const outside = document.body.appendChild( document.createElement( 'button' ) );
                outside.focus();
                expect( question().shadowRoot.activeElement ).toBe( button( 'Continue' ) );

                const escape = new KeyboardEvent( 'keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true } );
                button( 'Continue' ).dispatchEvent( escape );
                button( 'Go back' ).focus();
                document.activeElement.blur();
                document.body.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'k', bubbles: true, cancelable: true } ) );
                expect( question().shadowRoot.activeElement ).toBe( button( 'Continue' ) );
                expect( escape.defaultPrevented ).toBe( true );
                expect( heard ).not.toHaveBeenCalled();
                expect( question() ).not.toBeNull();

                button( 'Continue' ).dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Tab', bubbles: true, cancelable: true, composed: true } ) );
                expect( question().shadowRoot.activeElement ).toBe( button( 'Go back' ) );
                expect( heard ).not.toHaveBeenCalled();
                button( 'Go back' ).dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true } ) );
                expect( question().shadowRoot.activeElement ).toBe( button( 'Continue' ) );
                document.removeEventListener( 'keydown', heard );
                tracker.stop();
            } );

            it( 'asks at once on a new address in the same page', async () => {
                const win = makePage();
                send.mockResolvedValue( { ...ASKING, isAsking: undefined } );
                const tracker = await track( win );
                await Promise.resolve();
                expect( question() ).toBeNull();
                send.mockResolvedValue( ASKING );
                win.location.href = 'https://www.youtube.com/watch?v=2';
                await tick( 1, tracker );
                expect( send ).toHaveBeenLastCalledWith( expect.objectContaining( { url: 'https://www.youtube.com/watch?v=2', activeMs: 1000 } ) );
                expect( question() ).not.toBeNull();
                tracker.stop();
            } );

            it( 'doesn\u2019t ask with nothing left, since the block page takes over', async () => {
                send.mockResolvedValue( { ...ASKING, remainingMs: 0 } );
                const tracker = await track( makePage() );
                await Promise.resolve();
                expect( question() ).toBeNull();
                expect( indicator() ).toBeNull();
                tracker.stop();
            } );

            it( 'holds media that starts before the worker answers, and plays it only once this tab may spend', async () => {
                let answer;
                send.mockImplementation( () => new Promise( resolve => { answer = resolve; } ) );
                const playing = playable();
                const win = makePage( { media: [ playing ] } );
                const tracker = await track( win );
                expect( playing.pause ).toHaveBeenCalled();
                const late = playable();
                win.listeners[ 'document:play' ]( { target: late } );
                expect( late.pause ).toHaveBeenCalled();

                answer( { ...ASKING, isAsking: undefined } );
                for ( let step = 0; step < 3; step++ ) await Promise.resolve();
                expect( playing.play ).toHaveBeenCalled();
                expect( late.play ).toHaveBeenCalled();
                tracker.stop();
            } );

            it.each( [
                [ 'nothing is left', { ...ASKING, isAsking: undefined, remainingMs: 0 } ],
                [ 'the worker can\u2019t answer', { success: false } ]
            ] )( 'keeps media paused when %s', async ( _, reply ) => {
                send.mockResolvedValue( reply );
                const playing = playable();
                const win = makePage( { media: [ playing ] } );
                const tracker = await track( win );
                await tick( 2, tracker );
                win.listeners[ 'document:play' ]( { target: playing } );
                expect( playing.pause ).toHaveBeenCalled();
                expect( playing.play ).not.toHaveBeenCalled();
                tracker.stop();
            } );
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
