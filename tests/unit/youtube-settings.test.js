const { HIDE_SHORTS_KEY, HIDE_OTHER_SHORTS_KEY, MINI_PLAYER_KEY, isFeatureEnabled, watchFeature } = require( '../../src/youtube-settings' );

describe( 'YouTube settings', () => {
    const emitChange = ( changes, areaName = 'sync' ) => {
        const [ listener ] = chrome.storage.onChanged.addListener.mock.lastCall;
        listener( changes, areaName );
    };

    it( 'should treat a feature as on unless it was switched off', () => {
        expect( isFeatureEnabled( undefined, HIDE_SHORTS_KEY ) ).toBe( true );
        expect( isFeatureEnabled( {}, HIDE_SHORTS_KEY ) ).toBe( true );
        expect( isFeatureEnabled( { [ HIDE_SHORTS_KEY ]: true }, HIDE_SHORTS_KEY ) ).toBe( true );
        expect( isFeatureEnabled( { [ HIDE_SHORTS_KEY ]: false }, HIDE_SHORTS_KEY ) ).toBe( false );
    } );

    it( 'should leave Shorts outside Home alone unless asked', () => {
        expect( isFeatureEnabled( {}, HIDE_OTHER_SHORTS_KEY ) ).toBe( false );
        expect( isFeatureEnabled( { [ HIDE_OTHER_SHORTS_KEY ]: true }, HIDE_OTHER_SHORTS_KEY ) ).toBe( true );
    } );

    it( 'should report the saved value, then later changes to that feature only', async () => {
        const onChange = jest.fn();
        chrome.storage.sync.get.mockResolvedValue( { [ HIDE_SHORTS_KEY ]: false } );

        await watchFeature( HIDE_SHORTS_KEY, onChange );
        expect( onChange.mock.calls ).toEqual( [ [ false ] ] );

        emitChange( { [ MINI_PLAYER_KEY ]: { newValue: false } } );
        emitChange( { [ HIDE_SHORTS_KEY ]: { newValue: true } }, 'local' );
        expect( onChange ).toHaveBeenCalledTimes( 1 );

        emitChange( { [ HIDE_SHORTS_KEY ]: { newValue: true } } );
        expect( onChange ).toHaveBeenLastCalledWith( true );
    } );

    it( 'should not let a slow initial read overwrite a newer change', async () => {
        const onChange = jest.fn();
        let finishRead;
        chrome.storage.sync.get.mockReturnValue( new Promise( resolve => { finishRead = resolve; } ) );

        const ready = watchFeature( HIDE_SHORTS_KEY, onChange );
        emitChange( { [ HIDE_SHORTS_KEY ]: { newValue: false } } );
        finishRead( {} );
        await ready;

        expect( onChange.mock.calls ).toEqual( [ [ false ] ] );
    } );

    it( 'should keep the feature on when settings cannot be read', async () => {
        const onChange = jest.fn();
        chrome.storage.sync.get.mockRejectedValue( new Error( 'Storage unavailable' ) );
        jest.spyOn( console, 'error' ).mockImplementation( () => {} );

        await watchFeature( MINI_PLAYER_KEY, onChange );

        expect( onChange.mock.calls ).toEqual( [ [ true ] ] );
        expect( console.error ).toHaveBeenCalled();
        console.error.mockRestore();
    } );

    it( 'should switch the feature off with the whole tool, and back to its own setting', async () => {
        const onChange = jest.fn();
        chrome.storage.sync.get.mockResolvedValue( {} );
        await watchFeature( HIDE_SHORTS_KEY, onChange );

        emitChange( { 'toolEnabled:youtube': { newValue: false } } );
        emitChange( { [ HIDE_SHORTS_KEY ]: { newValue: false } } );
        emitChange( { [ HIDE_SHORTS_KEY ]: { newValue: true } } );
        expect( onChange.mock.calls ).toEqual( [ [ true ], [ false ] ] );

        emitChange( { 'toolEnabled:youtube': { oldValue: false } } );
        expect( onChange ).toHaveBeenLastCalledWith( true );
    } );
} );
