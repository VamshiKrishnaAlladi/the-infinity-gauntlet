const SITE = 'https://www.reddit.com/r/all';
const BLOCKED_SITE = `chrome-extension://test/src/blocked.html?url=${encodeURIComponent( SITE )}`;

describe( 'Switching tools off in the background', () => {
    let worker;
    let synced;

    const settle = async () => { for ( let turn = 0; turn < 30; turn++ ) await Promise.resolve(); };
    const send = message => worker.handleMessage( message );
    const visit = url => worker.handleNavigation( { frameId: 0, tabId: 9, url } );
    const pressShortcut = async () => {
        for ( const [ listener ] of chrome.commands.onCommand.addListener.mock.calls ) await listener( 'capture-page' );
    };

    async function setTool( toolId, isOn ) {
        const key = `toolEnabled:${toolId}`;
        synced[ key ] = isOn;
        for ( const [ listener ] of chrome.storage.onChanged.addListener.mock.calls ) {
            await listener( { [ key ]: { newValue: isOn } }, 'sync' );
        }
    }

    beforeEach( async () => {
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        synced = { blockedUrls: [ 'reddit.com' ] };
        chrome.storage.local.get.mockResolvedValue( {} );
        chrome.storage.session.get.mockResolvedValue( {} );
        chrome.storage.sync.get.mockImplementation( async () => ( { ...synced } ) );
        chrome.storage.sync.set.mockImplementation( async changes => { Object.assign( synced, changes ); } );
        chrome.tabs.query.mockResolvedValue( [ { id: 9, windowId: 1, active: true, url: SITE } ] );
        jest.isolateModules( () => {
            worker = require( '../../src/service-worker' );
        } );
        await settle();
        chrome.tabs.update.mockClear();
    } );

    afterEach( () => {
        worker.stopBadgeUpdate();
        worker.stopBypassExpirationChecker();
        jest.restoreAllMocks();
    } );

    it( 'should let every site load while Blocking is off, and keep the list', async () => {
        await setTool( 'blocking', false );
        await visit( SITE );
        await send( { type: 'addUrl', url: 'x.com' } );

        expect( chrome.tabs.update ).not.toHaveBeenCalled();
        expect( synced.blockedUrls ).toEqual( [ 'reddit.com', 'x.com' ] );
    } );

    it( 'should bring blocked tabs back when Blocking is switched off', async () => {
        chrome.tabs.query.mockResolvedValue( [ { id: 9, url: BLOCKED_SITE } ] );
        await setTool( 'blocking', false );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: SITE } );
    } );

    it( 'should block open tabs when Blocking is switched on again, without old allowances', async () => {
        await send( { type: 'addBypass', url: SITE, duration: 60000 } );
        await setTool( 'blocking', false );
        await setTool( 'blocking', true );

        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: BLOCKED_SITE } );
        expect( ( await send( { type: 'getAllowances' } ) ).allowances ).toEqual( [] );
    } );

    it( 'should keep blocking when the switch cannot be read', async () => {
        chrome.storage.sync.get.mockImplementation( async keys => {
            if ( keys.includes( 'toolEnabled:blocking' ) ) throw new Error( 'Storage unavailable' );
            return { ...synced };
        } );
        await visit( SITE );
        expect( chrome.tabs.update ).toHaveBeenCalledWith( 9, { url: BLOCKED_SITE } );
    } );

    it( 'should list allowances with the one that ends first at the top', async () => {
        await send( { type: 'addBypass', url: SITE, duration: 600000 } );
        await send( { type: 'addBypass', url: 'https://x.com/', duration: 60000 } );

        const { allowances } = await send( { type: 'getAllowances' } );
        expect( allowances ).toEqual( [
            { hostname: 'x.com', durationMs: 60000, expiresAt: expect.any( Number ) },
            { hostname: 'www.reddit.com', durationMs: 600000, expiresAt: expect.any( Number ) }
        ] );
    } );

    it( 'should drop an allowance only when no remaining entry needs it', async () => {
        synced.blockedUrls = [ 'reddit.com', 'page:https://www.reddit.com/r/all' ];
        await send( { type: 'addBypass', url: SITE, duration: 60000 } );

        await send( { type: 'removeUrl', url: 'reddit.com' } );
        expect( ( await send( { type: 'getAllowances' } ) ).allowances ).toHaveLength( 1 );

        await send( { type: 'removeUrl', url: 'page:https://www.reddit.com/r/all' } );
        expect( ( await send( { type: 'getAllowances' } ) ).allowances ).toEqual( [] );
    } );

    it( 'should ignore the capture shortcut while Screenshots is off', async () => {
        await setTool( 'screenshots', false );
        await pressShortcut();
        expect( chrome.scripting.executeScript ).not.toHaveBeenCalled();
    } );

    it( 'should say on the page why a capture from the shortcut failed', async () => {
        const huge = { scrollWidth: 40000, scrollHeight: 40000, viewportHeight: 900 };
        chrome.scripting.executeScript.mockResolvedValue( [ { result: huge } ] );
        await pressShortcut();

        const lastCall = chrome.scripting.executeScript.mock.lastCall[ 0 ];
        expect( lastCall.args[ 1 ] ).toContain( 'too large' );
    } );
} );
