const {
    readSettings, readSettingsWithPrefix, saveSettings, watchStorage
} = require( '../../src/utils/settings-store' );
const { getToolList, orderTools, setToolOn, saveToolOrder, isToolListKey } = require( '../../src/tools/tool-list' );

describe( 'Settings store', () => {
    it( 'should fill in the default for anything never saved', async () => {
        chrome.storage.sync.get.mockResolvedValue( { size: 5, isOn: false } );
        expect( await readSettings( { size: 1, isOn: true, name: 'a' } ) ).toEqual( { size: 5, isOn: false, name: 'a' } );
        expect( chrome.storage.sync.get ).toHaveBeenCalledWith( [ 'size', 'isOn', 'name' ] );
    } );

    it( 'should find settings by the start of their name', async () => {
        chrome.storage.sync.get.mockResolvedValue( { 'site:a': 'on', other: 1, 'site:b': 'off' } );
        expect( await readSettingsWithPrefix( 'site:' ) ).toEqual( { 'site:a': 'on', 'site:b': 'off' } );
    } );

    it( 'should save values and remove the ones set to undefined', async () => {
        await saveSettings( { a: false, b: undefined } );
        expect( chrome.storage.sync.set ).toHaveBeenCalledWith( { a: false } );
        expect( chrome.storage.sync.remove ).toHaveBeenCalledWith( [ 'b' ] );
    } );

    it( 'should report only relevant changes, and stop when asked', () => {
        const controller = new AbortController();
        const onChange = jest.fn();
        watchStorage( { isRelevant: key => key === 'a', onChange, signal: controller.signal } );
        const [ listener ] = chrome.storage.onChanged.addListener.mock.lastCall;

        listener( { b: {} }, 'sync' );
        listener( { a: {} }, 'local' );
        expect( onChange ).not.toHaveBeenCalled();
        listener( { a: {}, b: {} }, 'sync' );
        expect( onChange ).toHaveBeenCalledTimes( 1 );

        controller.abort();
        expect( chrome.storage.onChanged.removeListener ).toHaveBeenCalledWith( listener );
    } );
} );

describe( 'Tool list', () => {
    it( 'should keep the built-in order until one is chosen', () => {
        const tools = [ { id: 'a' }, { id: 'b' }, { id: 'c' } ];
        const order = saved => orderTools( tools, saved ).map( tool => tool.id ).join( '' );
        expect( [ order( undefined ), order( [ 'c', 'a' ] ), order( 'broken' ) ] ).toEqual( [ 'abc', 'cab', 'abc' ] );
    } );

    it( 'should treat every tool as on until it is switched off', async () => {
        chrome.storage.sync.get.mockResolvedValue( { 'toolEnabled:youtube': false } );
        const states = ( await getToolList() ).map( ( { tool, isOn } ) => [ tool.id, isOn ] );
        expect( states ).toEqual( [
            [ 'blocking', true ], [ 'appearance', true ], [ 'screenshots', true ], [ 'youtube', false ]
        ] );
    } );

    it( 'should save the order and the switches under their own names', async () => {
        await saveToolOrder( [ { id: 'b' }, { id: 'a' } ] );
        expect( chrome.storage.sync.set ).toHaveBeenLastCalledWith( { toolOrder: [ 'b', 'a' ] } );
        await setToolOn( { id: 'blocking' }, false );
        expect( chrome.storage.sync.set ).toHaveBeenLastCalledWith( { 'toolEnabled:blocking': false } );
        expect( [ 'toolOrder', 'toolEnabled:blocking', 'blockedUrls' ].map( isToolListKey ) ).toEqual( [ true, true, false ] );
    } );
} );
