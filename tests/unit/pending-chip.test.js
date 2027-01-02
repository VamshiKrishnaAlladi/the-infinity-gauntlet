const { createPendingChip, createPendingStatus, formatCountdown } = require( '../../src/ui/pending-chip' );
const { getSlowChange, startSlowChange } = require( '../../src/utils/slow-changes' );

describe( 'Pending chip', () => {
    afterEach( () => {
        document.body.innerHTML = '';
    } );

    it.each( [ [ 0, '0:00' ], [ 7, '0:07' ], [ 42, '0:42' ], [ 60, '1:00' ], [ 125, '2:05' ] ] )(
        'should show %i seconds as %s', ( seconds, shown ) => {
            expect( formatCountdown( seconds ) ).toBe( shown );
        }
    );

    it( 'should show a status, a divider, and a named Keep button with the undo arrow', () => {
        const onKeep = jest.fn();
        const chip = createPendingChip( { keepName: 'Keep the wait as it is', onKeep } );
        chip.show( [ 'Short', ' applies in 0:42' ] );
        const [ status, divider, keep ] = chip.element.children;
        expect( [ chip.element.className, status.textContent, divider.className ] )
            .toEqual( [ 'pending-chip', 'Short applies in 0:42', 'chip-divider' ] );
        expect( [ keep.tagName, keep.type, keep.getAttribute( 'aria-label' ), keep.textContent ] )
            .toEqual( [ 'BUTTON', 'button', 'Keep the wait as it is', 'Keep as it is' ] );
        expect( keep.querySelector( '.icon' ).dataset.icon ).toBe( 'undo' );
        keep.click();
        expect( onKeep ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'should follow a slow change, stand in for the details, and hand the focus on when kept', () => {
        jest.useFakeTimers();
        const controller = new AbortController();
        const onChange = jest.fn();
        const returnTo = document.createElement( 'button' );
        const chip = createPendingStatus( {
            id: 'test-change', describe: ( value, time ) => [ `${value} in ${time}` ], keepName: 'Keep it',
            signal: controller.signal, onChange, returnFocus: () => returnTo.focus()
        } );
        document.body.append( chip, returnTo );
        expect( chip.hidden ).toBe( true );
        expect( onChange ).toHaveBeenLastCalledWith( false );

        startSlowChange( 'test-change', { seconds: 60, value: 'Short', apply: () => { } } );
        expect( [ chip.hidden, chip.textContent ] ).toEqual( [ false, 'Short in 1:00Keep as it is' ] );
        expect( onChange ).toHaveBeenLastCalledWith( true );

        chip.querySelector( 'button' ).focus();
        chip.querySelector( 'button' ).click();
        expect( getSlowChange( 'test-change' ) ).toBeUndefined();
        expect( chip.hidden ).toBe( true );
        expect( document.activeElement ).toBe( returnTo );
        controller.abort();
        jest.useRealTimers();
    } );
} );
