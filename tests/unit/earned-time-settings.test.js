const { BODY, createExtension, settle } = require( '../helpers/main-page' );
const { installCanvas } = require( '../helpers/canvas' );

const FUN = {
    id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com/watch' ],
    earnMinutes: 10, spendMinutes: 10, expiryDays: 7, capMinutes: 120
};

describe( 'Earned time settings', () => {
    let extension;

    async function openBlocking( saved = {}, earned = { balances: { fun: 90000 }, loans: { fun: 0 } } ) {
        history.replaceState( null, '', '/#/blocking' );
        extension = createExtension( saved );
        const answer = chrome.runtime.sendMessage.getMockImplementation();
        chrome.runtime.sendMessage.mockImplementation( async message => ( message.type === 'getEarnedBalances'
            ? { success: true, ...earned }
            : answer( message ) ) );
        document.body.innerHTML = BODY;
        await jest.isolateModulesAsync( async () => {
            await require( '../../src/main' ).ready;
        } );
        await settle();
    }

    const named = name => document.querySelector( `[aria-label="${name}"]` );
    const groupForm = () => document.querySelector( 'form.editor' );
    const closeButton = () => groupForm().querySelector( '.editor-top [aria-label^="Close"]' );
    const groupRow = name => named( 'Earning groups' ).querySelector( `[aria-label="Edit ${name}"]` );
    const status = () => groupForm().querySelector( '[role="status"]' ).textContent;
    const problem = () => [ ...document.querySelectorAll( '[role="alert"]:not([hidden])' ) ].map( element => element.textContent ).join();
    const prompt = () => [ ...document.querySelectorAll( '.prompt:not([hidden])' ) ].map( element => element.textContent ).join();
    const button = label => [ ...document.querySelectorAll( 'button' ) ].find( element => element.textContent === label );
    const sent = type => chrome.runtime.sendMessage.mock.calls.map( ( [ message ] ) => message ).filter( message => message.type === type );
    const savedGroups = () => extension.state.synced.earnedTimeGroups;

    async function click( element ) {
        element.click();
        await settle();
    }

    const dialog = () => document.querySelector( 'dialog.ask-dialog' );
    const dialogText = () => [ dialog().querySelector( 'h2' ).textContent, dialog().querySelector( 'p' ).textContent ];
    const answer = label => click( [ ...dialog().querySelectorAll( 'button' ) ].find( element => element.textContent === label ) );

    const siteList = label => [ ...groupForm().querySelectorAll( 'fieldset' ) ].find( list => list.querySelector( 'legend' ).textContent === label );
    const siteInputs = label => [ ...siteList( label ).querySelectorAll( 'input' ) ];
    const rowProblem = label => [ ...siteList( label ).querySelectorAll( '.error:not([hidden])' ) ].map( element => element.textContent ).join();
    const rateInput = () => document.getElementById( 'group-rate' );

    function type( input, value ) {
        input.value = value;
        input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
    }

    const saveButton = () => groupForm().querySelector( 'button[type="submit"]' );
    const ratePill = () => groupForm().querySelector( '.rate-pill' );

    async function save() {
        await click( saveButton() );
    }

    function press( element, key ) {
        const event = new KeyboardEvent( 'keydown', { key, bubbles: true, cancelable: true } );
        element.dispatchEvent( event );
        return event;
    }

    // Clicking the pill turns its number into a field; `how` takes it with Enter or by leaving it.
    async function setRate( value, how = 'Enter' ) {
        await click( ratePill() );
        const input = rateInput();
        type( input, value );
        if ( how === 'Enter' ) press( input, 'Enter' );
        else input.dispatchEvent( new FocusEvent( 'blur' ) );
        await settle();
    }

    // One site per line, as in a row each.
    function setSites( label, text ) {
        const sites = text ? text.split( '\n' ) : [];
        while ( siteInputs( label ).length < sites.length ) named( `Add ${label.replace( /s$/, '' )}` ).click();
        siteInputs( label ).forEach( ( input, index ) => type( input, sites[ index ] || '' ) );
    }

    async function fillGroup( { name = 'Fun', earn = '', spend = '', rate, isSaving = true } = {} ) {
        type( document.getElementById( 'group-name' ), name );
        if ( rate !== undefined ) await setRate( rate );
        setSites( 'Earn sites', earn );
        setSites( 'Spend sites', spend );
        if ( isSaving ) await save();
    }

    async function blockSite( address ) {
        await click( button( 'Add site' ) );
        document.getElementById( 'site-address' ).value = address;
        document.getElementById( 'block-scope' ).value = 'section';
        document.querySelector( 'form' ).dispatchEvent( new Event( 'submit', { cancelable: true, bubbles: true } ) );
        await settle();
    }

    beforeEach( () => {
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        installCanvas();
        window.scrollTo = jest.fn();
    } );

    afterEach( () => {
        jest.restoreAllMocks();
        document.body.innerHTML = '';
    } );

    it( 'should list groups with the time they have to spend, even while a loan is owed', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        const row = named( 'Earning groups' ).children[ 0 ];
        const head = row.querySelector( '.row-open' );
        expect( [ ...head.children ].map( child => [ child.className, child.textContent ] ) ).toEqual( [
            [ 'row-name', 'Fun' ],
            [ 'row-details', '1 Earn · 1 Spend · 1 : 1 · Holds 2 hrs' ],
            [ 'head-balance', 'Earned 1 min 30 secs' ]
        ] );
        expect( head.querySelector( '.row-name' ).title ).toBe( 'Fun' );
        expect( head.querySelector( '.head-balance b' ).textContent ).toBe( '1 min 30 secs' );
        expect( named( 'Earning groups' ).closest( 'section' ).textContent ).not.toContain( 'pays for' );
        const section = named( 'Earning groups' ).closest( 'section' );
        expect( section.querySelector( 'h2' ).textContent ).toBe( 'Earning groups' );
        const add = button( 'Add group' );
        expect( [ add.className, add.querySelector( '.icon' ).dataset.icon, section.contains( add ) ] ).toEqual( [ 'btn add-item', 'plus', true ] );
        expect( row.textContent ).not.toContain( '5:00' );
    } );

    it( 'should list a group below zero as owed once its loan is closed', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } }, { balances: { fun: -300000 }, loans: { fun: 0 } } );
        const row = named( 'Earning groups' ).children[ 0 ];
        expect( row.querySelector( '.head-balance.owed' ).textContent ).toBe( 'Owes 5 mins' );
        expect( row.querySelector( '.head-balance.owed b' ).textContent ).toBe( '5 mins' );
        expect( row.querySelector( '.head-balance' ).title ).toMatch( /^Owed: earned time fills this first/ );
    } );

    it( 'should list a group spending a loan as borrowed', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } }, { balances: { fun: -120000 }, loans: { fun: 300000 } } );
        const row = named( 'Earning groups' ).children[ 0 ];
        expect( row.querySelector( '.head-balance.borrowed' ).textContent ).toBe( 'Borrowed 2 mins' );
    } );

    it( 'should say a group has earned nothing yet in words', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } }, { balances: { fun: 0 } } );
        expect( groupRow( 'Fun' ).querySelector( '.head-balance' ).textContent ).toBe( 'Earned 0 mins' );
    } );

    it( 'should add a group', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        await fillGroup( { name: 'Books', earn: 'learn.example\nread.example/a', spend: 'youtube.com/watch' } );
        expect( savedGroups() ).toEqual( [ expect.objectContaining( {
            name: 'Books', earnSites: [ 'learn.example', 'read.example/a' ], spendSites: [ 'youtube.com/watch' ], earnMinutes: 10, spendMinutes: 10, expiryDays: 7, capMinutes: 120
        } ) ] );
        expect( groupForm().hidden ).toBe( false );
        expect( status() ).toBe( 'Saved' );
        expect( saveButton().textContent ).toBe( 'Save' );
    } );

    it( 'should keep changes in the form until Save, however long it waits or a field is left', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( groupRow( 'Fun' ) );
        const name = document.getElementById( 'group-name' );
        type( name, 'Funny' );
        name.dispatchEvent( new FocusEvent( 'focusout', { bubbles: true } ) );
        await new Promise( resolve => setTimeout( resolve, 700 ) );
        await settle();
        expect( savedGroups()[ 0 ].name ).toBe( 'Fun' );
        expect( groupRow( 'Funny' ) ).toBeNull();

        await save();
        expect( savedGroups()[ 0 ].name ).toBe( 'Funny' );
        expect( status() ).toBe( 'Saved' );
        expect( groupRow( 'Funny' ) ).not.toBeNull();
    } );

    it( 'should ask in a dialog before opening another group over changes that aren’t saved', async () => {
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'reddit.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, BOOKS ] } } );
        const confirm = jest.spyOn( window, 'confirm' );
        await click( groupRow( 'Fun' ) );
        type( document.getElementById( 'group-name' ), 'Funny' );

        await click( groupRow( 'Books' ) );
        expect( dialogText() ).toEqual( [ 'Unsaved changes', '\u201cFun\u201d has changes that aren\u2019t saved.' ] );
        expect( [ ...dialog().querySelectorAll( 'button' ) ].map( element => [ element.textContent, element.className ] ) )
            .toEqual( [ [ 'Cancel', 'btn' ], [ 'Discard', 'btn' ], [ 'Save', 'btn primary' ] ] );
        expect( document.activeElement.textContent ).toBe( 'Save' );
        await answer( 'Cancel' );
        expect( dialog() ).toBeNull();
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Fun' );
        expect( document.getElementById( 'group-name' ).value ).toBe( 'Funny' );

        await click( groupRow( 'Books' ) );
        await answer( 'Discard' );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Books' );
        expect( savedGroups()[ 0 ].name ).toBe( 'Fun' );
        expect( confirm ).not.toHaveBeenCalled();
    } );

    it( 'should stay on the group when the dialog is left with Esc, and keep Tab inside it', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( groupRow( 'Fun' ) );
        type( document.getElementById( 'group-name' ), 'Funny' );
        await click( button( 'Add group' ) );
        const save = document.activeElement;
        press( save, 'Tab' );
        expect( document.activeElement.textContent ).toBe( 'Cancel' );
        press( document.activeElement, 'Escape' );
        await settle();
        expect( dialog() ).toBeNull();
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Fun' );
        expect( document.getElementById( 'group-name' ).value ).toBe( 'Funny' );
    } );

    it( 'should save from the dialog and then do what was asked', async () => {
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'reddit.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, BOOKS ] } } );
        await click( groupRow( 'Fun' ) );
        type( document.getElementById( 'group-name' ), 'Funny' );
        await click( groupRow( 'Books' ) );
        await answer( 'Save' );
        expect( savedGroups()[ 0 ].name ).toBe( 'Funny' );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Books' );

        type( document.getElementById( 'group-name' ), 'Novels' );
        await click( button( 'Add group' ) );
        await answer( 'Save' );
        expect( savedGroups()[ 1 ].name ).toBe( 'Novels' );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'New group' );
    } );

    it( 'should let a looser change from the dialog wait, with Keep as it is, and still move on', async () => {
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'reddit.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, BOOKS ] } } );
        await click( groupRow( 'Fun' ) );
        type( document.getElementById( 'group-capAmount' ), '3' );
        await click( closeButton() );
        await answer( 'Save' );
        expect( groupForm() ).toBeNull();
        expect( savedGroups()[ 0 ].capMinutes ).toBe( 120 );
        expect( groupRow( 'Fun' ).closest( '.group-head' ).querySelector( '.chip-status' ).textContent ).toBe( 'Changes apply in 1:00' );
        expect( named( 'Keep as it is Fun' ) ).not.toBeNull();
    } );

    it( 'should stay on the group and show the problem when Save from the dialog fails', async () => {
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'reddit.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, BOOKS ] } } );
        await click( groupRow( 'Fun' ) );
        type( document.getElementById( 'group-name' ), '' );
        await click( groupRow( 'Books' ) );
        await answer( 'Save' );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Fun' );
        expect( problem() ).toContain( 'Give the group a name.' );
        expect( savedGroups()[ 0 ].name ).toBe( 'Fun' );
    } );

    it( 'should not count a change that was undone, whatever the cap’s unit or the sites’ order', async () => {
        const TWO = { ...FUN, spendSites: [ 'youtube.com/watch', 'reddit.com' ] };
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'x.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ TWO, BOOKS ] } } );
        await click( groupRow( 'Fun' ) );
        const name = document.getElementById( 'group-name' );
        type( name, 'Funny' );
        type( name, ' Fun ' );
        type( document.getElementById( 'group-capAmount' ), '120' );
        const unit = document.getElementById( 'group-capUnit' );
        unit.value = 'minutes';
        unit.dispatchEvent( new Event( 'input', { bubbles: true } ) );
        setSites( 'Spend sites', ' reddit.com \nyoutube.com/watch' );
        await setRate( '2' );
        await setRate( '1' );

        await save();
        expect( status() ).toBe( 'Saved' );
        expect( named( 'Earning groups' ).textContent ).not.toContain( 'Changes apply in' );
        await click( groupRow( 'Books' ) );
        expect( dialog() ).toBeNull();
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Books' );
        expect( savedGroups()[ 0 ] ).toEqual( TWO );
    } );

    it( 'should ask before closing a group with changes that aren’t saved, and drop them', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( groupRow( 'Fun' ) );
        type( document.getElementById( 'group-name' ), 'Funny' );

        await click( closeButton() );
        expect( dialogText()[ 1 ] ).toBe( '\u201cFun\u201d has changes that aren\u2019t saved.' );
        await answer( 'Cancel' );
        expect( groupForm().hidden ).toBe( false );

        await click( groupRow( 'Fun' ) );
        await answer( 'Discard' );
        expect( groupForm() ).toBeNull();
        expect( savedGroups() ).toEqual( [ FUN ] );
        await click( groupRow( 'Fun' ) );
        expect( document.getElementById( 'group-name' ).value ).toBe( 'Fun' );
    } );

    it( 'should hide the details whole when the name has to be cut, and show them again once it fits', async () => {
        const width = { name: 0 };
        jest.spyOn( HTMLElement.prototype, 'scrollWidth', 'get' ).mockImplementation( function () {
            return this.classList.contains( 'row-name' ) ? width.name : 0;
        } );
        jest.spyOn( HTMLElement.prototype, 'clientWidth', 'get' ).mockImplementation( () => 100 );
        width.name = 140;
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        const details = () => groupRow( 'Fun' ).querySelector( '.row-details' );
        expect( details().hidden ).toBe( true );

        width.name = 60;
        await click( groupRow( 'Fun' ) );
        expect( details().hidden ).toBe( false );
    } );

    it( 'should keep group names to 30 characters, with a count that always shows', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        const name = document.getElementById( 'group-name' );
        const count = document.getElementById( 'group-name-count' );
        expect( name.getAttribute( 'maxlength' ) ).toBe( '30' );
        expect( [ count.hidden, count.textContent, count.parentElement ] ).toEqual( [ false, '0/30', name.parentElement ] );
        type( name, 'a'.repeat( 25 ) );
        expect( count.textContent ).toBe( '25/30' );
    } );

    it( 'should leave a longer name from before as it is until the group is saved again', async () => {
        const long = 'A name from before the limit came in';
        await openBlocking( { synced: { earnedTimeGroups: [ { ...FUN, name: long } ] } } );
        expect( groupRow( long ).querySelector( '.row-name' ).title ).toBe( long );
        await click( groupRow( long ) );
        const count = document.getElementById( 'group-name-count' );
        expect( document.getElementById( 'group-name' ).value ).toBe( long );
        expect( [ count.textContent, count.classList.contains( 'over' ) ] ).toEqual( [ '36/30', true ] );

        await fillGroup( { name: long, earn: 'learn.example', spend: 'youtube.com/watch\nreddit.com' } );
        expect( groupForm().textContent ).toContain( 'Keep the name to 30 characters or fewer.' );
        expect( savedGroups()[ 0 ].name ).toBe( long );

        await fillGroup( { name: 'A name from before', earn: 'learn.example', spend: 'youtube.com/watch\nreddit.com' } );
        expect( savedGroups()[ 0 ].name ).toBe( 'A name from before' );
    } );

    it( 'should open a group by its whole row, and close it again', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        const row = groupRow( 'Fun' );
        expect( row.tagName ).toBe( 'BUTTON' );
        expect( row.textContent ).toContain( 'Earned 1 min 30 secs' );
        expect( row.getAttribute( 'aria-expanded' ) ).toBe( 'false' );
        expect( button( 'Edit' ) ).toBeUndefined();
        expect( named( 'Earning groups' ).querySelector( '[aria-label="Delete Fun"]' ) ).not.toBeNull();

        await click( row );
        expect( groupForm().hidden ).toBe( false );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Fun' );
        expect( document.getElementById( 'group-name' ).value ).toBe( 'Fun' );
        expect( siteInputs( 'Spend sites' ).map( input => input.value ) ).toEqual( [ 'youtube.com/watch' ] );
        expect( groupRow( 'Fun' ).getAttribute( 'aria-expanded' ) ).toBe( 'true' );

        await click( closeButton() );
        expect( groupForm() ).toBeNull();
        expect( groupRow( 'Fun' ).getAttribute( 'aria-expanded' ) ).toBe( 'false' );
        expect( button( 'Cancel' ) ).toBeUndefined();
        expect( savedGroups() ).toEqual( [ FUN ] );
    } );

    it( 'should open a group inside its own card, one at a time, and close it from the head or \u00d7', async () => {
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'reddit.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, BOOKS ] } } );
        const cards = () => [ ...named( 'Earning groups' ).children ];

        await click( groupRow( 'Fun' ) );
        expect( groupForm().closest( 'li' ) ).toBe( cards()[ 0 ] );
        expect( cards()[ 0 ].classList.contains( 'open' ) ).toBe( true );
        expect( named( 'Earning groups' ).nextElementSibling ).not.toBe( groupForm() );

        await click( groupRow( 'Books' ) );
        expect( groupForm().closest( 'li' ) ).toBe( cards()[ 1 ] );
        expect( document.querySelectorAll( 'form.editor' ) ).toHaveLength( 1 );
        expect( cards()[ 0 ].classList.contains( 'open' ) ).toBe( false );
        expect( groupRow( 'Fun' ).getAttribute( 'aria-expanded' ) ).toBe( 'false' );

        await click( groupRow( 'Books' ) );
        expect( groupForm() ).toBeNull();
        expect( document.activeElement ).toBe( groupRow( 'Books' ) );

        await click( groupRow( 'Books' ) );
        expect( closeButton().querySelector( '.icon' ).dataset.icon ).toBe( 'close' );
        await click( closeButton() );
        expect( groupForm() ).toBeNull();
        expect( cards()[ 1 ].classList.contains( 'open' ) ).toBe( false );
    } );

    it( 'should open a new group in a card at the top of the list, and list it after the others once saved', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( button( 'Add group' ) );
        const cards = [ ...named( 'Earning groups' ).children ];
        expect( cards ).toHaveLength( 2 );
        expect( groupForm().closest( 'li' ) ).toBe( cards[ 0 ] );
        expect( document.activeElement ).toBe( document.getElementById( 'group-name' ) );

        await fillGroup( { name: 'Books', earn: 'read.example', spend: 'reddit.com' } );
        expect( savedGroups().map( group => group.name ) ).toEqual( [ 'Fun', 'Books' ] );
        expect( groupForm().closest( 'li' ) ).toBe( cards[ 0 ] );
        expect( named( 'Earning groups' ).children[ 0 ] ).toBe( cards[ 0 ] );
        expect( groupRow( 'Books' ).getAttribute( 'aria-expanded' ) ).toBe( 'true' );
        extension.write( extension.state.local, 'local', { earnedTime: {} } );
        await settle();
        expect( named( 'Earning groups' ).children[ 0 ] ).toBe( cards[ 0 ] );

        await click( groupRow( 'Books' ) );
        expect( [ ...named( 'Earning groups' ).children ].map( row => row.dataset.key ) ).toEqual( [ 'fun', savedGroups()[ 1 ].id ] );
        expect( document.activeElement ).toBe( groupRow( 'Books' ) );
    } );

    it( 'should keep the open card, its fields and the focus while the list is drawn again', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( groupRow( 'Fun' ) );
        const card = groupForm().closest( 'li' );
        const name = document.getElementById( 'group-name' );
        name.focus();
        name.value = 'Fu';
        extension.write( extension.state.local, 'local', { earnedTime: {} } );
        await settle();
        expect( named( 'Earning groups' ).children[ 0 ] ).toBe( card );
        expect( document.getElementById( 'group-name' ) ).toBe( name );
        expect( name.value ).toBe( 'Fu' );
        expect( document.activeElement ).toBe( name );
    } );

    it( 'should use the trash icon to remove a site, and to delete a group from the end of its head', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( groupRow( 'Fun' ) );
        expect( named( 'Remove learn.example' ).querySelector( '.icon' ).dataset.icon ).toBe( 'trash' );
        const remove = named( 'Delete Fun' );
        expect( remove.querySelector( '.icon' ).dataset.icon ).toBe( 'trash' );
        expect( remove.textContent ).toBe( '' );
        expect( remove.parentElement.classList.contains( 'group-head' ) ).toBe( true );
        expect( remove.parentElement.lastElementChild ).toBe( remove );
        expect( groupForm().contains( remove ) ).toBe( false );
        expect( button( 'Delete group' ) ).toBeUndefined();

        await click( closeButton() );
        expect( named( 'Delete Fun' ).parentElement.lastElementChild ).toBe( named( 'Delete Fun' ) );
    } );

    it( 'should ask before deleting a closed group from its head, without opening it', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ { ...FUN, spendSites: [] } ] } } );
        await click( named( 'Delete Fun' ) );
        expect( dialogText() ).toEqual( [ 'Delete \u201cFun\u201d?', 'Its 1 min 30 secs earned will be discarded.' ] );
        expect( document.activeElement.textContent ).toBe( 'Cancel' );
        await answer( 'Cancel' );
        expect( groupForm() ).toBeNull();
        expect( groupRow( 'Fun' ).getAttribute( 'aria-expanded' ) ).toBe( 'false' );

        await click( named( 'Delete Fun' ) );
        await answer( 'Delete' );
        expect( savedGroups() ).toEqual( [] );
        expect( groupForm() ).toBeNull();
    } );

    it.each( [
        [ 'owed', { balances: { fun: -360000 }, loans: { fun: 0 } }, 'Its 6 mins owed will be discarded.' ],
        [ 'borrowed', { balances: { fun: -120000 }, loans: { fun: 300000 } }, 'Its 2 mins borrowed will be discarded.' ],
        [ 'nothing', { balances: { fun: 0 }, loans: { fun: 0 } }, null ]
    ] )( 'should say in words what a group with %s loses when it is deleted', async ( _, earned, text ) => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } }, earned );
        await click( named( 'Delete Fun' ) );
        expect( dialog().querySelector( 'h2' ).textContent ).toBe( 'Delete \u201cFun\u201d?' );
        expect( dialog().querySelector( 'p' )?.textContent ?? null ).toBe( text );
        await answer( 'Cancel' );
    } );

    it( 'should show Add site as plain text with a plus', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        const add = named( 'Add Earn site' );
        expect( add.textContent ).toBe( 'Add site' );
        expect( add.querySelector( '.icon' ).dataset.icon ).toBe( 'plus' );
        expect( add.classList.contains( 'add-item' ) ).toBe( true );
    } );

    it( 'should save a new group only once it has a name, an Earn site and a Spend site', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        await fillGroup( { name: 'Books', earn: 'learn.example' } );
        expect( savedGroups() ).toBeUndefined();
        expect( rowProblem( 'Spend sites' ) ).toBe( 'Add a Spend site.' );

        await fillGroup( { name: 'Books', earn: 'learn.example', spend: 'youtube.com/watch' } );
        expect( savedGroups().map( group => group.name ) ).toEqual( [ 'Books' ] );
    } );

    // Regression: leaving an untouched new group by opening another one left its card behind, with nothing but a
    // button that closed whatever else was open.
    it( 'should let an untouched new group go, however it is left, without a card left behind', async () => {
        const BOOKS = { ...FUN, id: 'books', name: 'Books', earnSites: [ 'read.example' ], spendSites: [ 'reddit.com' ] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, BOOKS ] } } );
        const rows = () => [ ...named( 'Earning groups' ).children ].map( row => row.dataset.key );

        await click( button( 'Add group' ) );
        await click( groupRow( 'Books' ) );
        expect( rows() ).toEqual( [ 'fun', 'books' ] );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'Edit Books' );

        await click( groupRow( 'Books' ) );
        await click( button( 'Add group' ) );
        await click( button( 'Add group' ) );
        expect( rows() ).toHaveLength( 3 );
        type( document.getElementById( 'group-name' ), 'Half' );
        type( document.getElementById( 'group-name' ), '' );
        await click( closeButton() );
        expect( dialog() ).toBeNull();
        expect( rows() ).toEqual( [ 'fun', 'books' ] );
        for ( const key of rows() ) {
            const head = named( 'Earning groups' ).querySelector( `[data-key="${key}"] .group-head` );
            expect( [ ...head.querySelectorAll( 'button' ) ].map( element => element.getAttribute( 'aria-label' ).split( ' ' )[ 0 ] ) ).toEqual( [ 'Edit', 'Delete' ] );
        }
        expect( savedGroups() ).toEqual( [ FUN, BOOKS ] );
    } );

    it( 'should ask before leaving a new group with anything in it, and keep it open if Save finds it unfinished', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( button( 'Add group' ) );
        await fillGroup( { name: 'Books', earn: 'learn.example', isSaving: false } );

        await click( groupRow( 'Fun' ) );
        expect( dialogText() ).toEqual( [ 'Unsaved changes', 'The new group \u201cBooks\u201d isn\u2019t saved yet.' ] );
        await answer( 'Save' );
        expect( groupForm().getAttribute( 'aria-label' ) ).toBe( 'New group' );
        expect( rowProblem( 'Spend sites' ) ).toBe( 'Add a Spend site.' );

        await click( closeButton() );
        await answer( 'Discard' );
        expect( [ ...named( 'Earning groups' ).children ].map( row => row.dataset.key ) ).toEqual( [ 'fun' ] );
        await click( button( 'Add group' ) );
        expect( document.getElementById( 'group-name' ).value ).toBe( '' );
        expect( savedGroups() ).toEqual( [ FUN ] );
    } );

    it( 'should take a group saved with no name and no sites out of storage, leaving the rest as saved', async () => {
        const ODD = { id: 'odd', name: 'Odd', earnSites: [ ' learn.example ' ], spendSites: [] };
        await openBlocking( { synced: { earnedTimeGroups: [ FUN, { id: 'stuck', name: '', earnSites: [], spendSites: [] }, ODD ] } } );
        expect( [ ...named( 'Earning groups' ).children ].map( row => row.dataset.key ) ).toEqual( [ 'fun', 'odd' ] );
        expect( savedGroups() ).toEqual( [ FUN, ODD ] );
    } );

    it( 'should not write the groups when none is unfinished', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        expect( chrome.storage.sync.set.mock.calls.filter( ( [ values ] ) => 'earnedTimeGroups' in values ) ).toEqual( [] );
    } );

    it( 'should edit the rate in its own label, taking it with Enter or by leaving it', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        const shownRate = () => [ ...groupForm().querySelector( '.flow-rate' ).children ].filter( part => !part.hidden ).map( part => part.textContent ).join( ' ' );
        expect( shownRate() ).toBe( '\u2192 1 : 1' );
        expect( button( 'Change' ) ).toBeUndefined();

        const pill = ratePill();
        await click( pill );
        expect( ratePill() ).toBe( pill );
        expect( pill.firstChild.textContent ).toBe( '1 : ' );
        expect( pill.contains( rateInput() ) ).toBe( true );
        expect( rateInput().value ).toBe( '1' );
        expect( document.activeElement ).toBe( rateInput() );

        type( rateInput(), '0.5' );
        expect( press( rateInput(), 'Enter' ).defaultPrevented ).toBe( true );
        await settle();
        expect( rateInput() ).toBeNull();
        expect( shownRate() ).toBe( '\u2192 1 : 0.5' );

        await setRate( '2', 'blur' );
        expect( rateInput() ).toBeNull();
        expect( shownRate() ).toBe( '\u2192 1 : 2' );

        await click( pill );
        type( rateInput(), '3' );
        press( rateInput(), 'Escape' );
        await settle();
        expect( shownRate() ).toBe( '\u2192 1 : 2' );
        expect( savedGroups() ).toBeUndefined();

        await click( closeButton() );
        await click( button( 'Add group' ) );
        expect( rateInput() ).toBeNull();

        await fillGroup( { name: 'Half', earn: 'a.example', spend: 'c.example', rate: '0.5' } );
        await click( closeButton() );
        await click( button( 'Add group' ) );
        await fillGroup( { name: 'Double', earn: 'b.example', spend: 'c.example', rate: '\u00d72' } );
        expect( savedGroups().map( ( { name, earnMinutes, spendMinutes } ) => [ name, earnMinutes, spendMinutes ] ) )
            .toEqual( [ [ 'Half', 2, 1 ], [ 'Double', 1, 2 ] ] );
        expect( named( 'Earning groups' ).textContent ).toContain( '1 : 0.5' );
    } );

    it( 'should refuse a rate that isn\u2019t a number within the limits', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        await fillGroup( { earn: 'a.example', spend: 'c.example', isSaving: false } );
        for ( const [ rate, how ] of [ [ 'fast', 'Enter' ], [ '0', 'blur' ], [ '-1', 'Enter' ], [ '11', 'blur' ] ] ) {
            await setRate( rate, how );
            expect( problem() ).toBe( 'Enter a number from 0.05 to 10, such as 0.5. The rate stays 1 : 1.' );
            expect( rateInput() ).toBeNull();
            expect( named( 'Change rate' ).textContent ).toBe( '1' );
        }
        expect( savedGroups() ).toBeUndefined();

        await save();
        expect( problem() ).toBe( '' );
        expect( savedGroups()[ 0 ] ).toEqual( expect.objectContaining( { earnMinutes: 10, spendMinutes: 10 } ) );
    } );

    it( 'should keep a saved ratio exactly unless the rate is changed', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ { ...FUN, earnMinutes: 3, spendMinutes: 1 } ] } } );
        expect( named( 'Earning groups' ).textContent ).toContain( '1 : 0.33' );
        await click( groupRow( 'Fun' ) );
        await fillGroup( { name: 'Fun 2', earn: 'learn.example', spend: 'youtube.com/watch' } );
        expect( savedGroups()[ 0 ] ).toEqual( expect.objectContaining( { name: 'Fun 2', earnMinutes: 3, spendMinutes: 1 } ) );
    } );

    it( 'should add and remove site rows', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        expect( siteInputs( 'Earn sites' ) ).toHaveLength( 1 );
        await click( named( 'Add Earn site' ) );
        expect( siteInputs( 'Earn sites' ) ).toHaveLength( 2 );
        expect( document.activeElement ).toBe( siteInputs( 'Earn sites' )[ 1 ] );

        siteInputs( 'Earn sites' )[ 0 ].value = 'a.example';
        siteInputs( 'Earn sites' )[ 0 ].dispatchEvent( new Event( 'input', { bubbles: true } ) );
        await click( named( 'Remove a.example' ) );
        expect( siteInputs( 'Earn sites' ) ).toHaveLength( 1 );
        await click( named( 'Remove Earn site' ) );
        expect( siteInputs( 'Earn sites' ).map( input => input.value ) ).toEqual( [ '' ] );
    } );

    describe( 'expiry and cap', () => {
        const capAmount = () => document.getElementById( 'group-capAmount' );
        const capUnit = () => document.getElementById( 'group-capUnit' );
        const capTotal = () => document.getElementById( 'group-cap-total' ).textContent;

        function setCap( amount, unit ) {
            type( capAmount(), amount );
            capUnit().value = unit;
            capUnit().dispatchEvent( new Event( 'input', { bubbles: true } ) );
        }

        it( 'should always show them, with Save alone at the end of the foot', async () => {
            await openBlocking();
            await click( button( 'Add group' ) );
            expect( groupForm().querySelector( 'details' ) ).toBeNull();
            expect( document.querySelector( 'label[for="group-expiryDays"]' ).textContent ).toBe( 'Expires after' );
            expect( document.querySelector( 'label[for="group-capAmount"]' ).textContent ).toBe( 'Holds at most' );
            expect( capUnit().tagName ).toBe( 'SELECT' );
            expect( capUnit().classList.contains( 'field' ) ).toBe( true );
            expect( [ ...capUnit().options ].map( option => option.value ) ).toEqual( [ 'minutes', 'hours' ] );
            const foot = saveButton().parentElement;
            expect( [ ...foot.children ].map( child => child.getAttribute( 'role' ) || child.textContent ) ).toEqual( [ 'status', 'Save' ] );
        } );

        it( 'should show a cap of whole hours in hours, and any other in minutes, always with the amount beside it', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN, { ...FUN, id: 'long', name: 'Long', earnSites: [ 'b.example' ], capMinutes: 150 } ] } } );
            expect( groupRow( 'Fun' ).textContent ).toContain( 'Holds 2 hrs' );
            expect( groupRow( 'Long' ).textContent ).toContain( 'Holds 2 hrs 30 mins' );

            await click( groupRow( 'Fun' ) );
            expect( [ capAmount().value, capUnit().value, capTotal() ] ).toEqual( [ '2', 'hours', '\u2192 2 hrs' ] );
            await click( groupRow( 'Long' ) );
            expect( [ capAmount().value, capUnit().value, capTotal() ] ).toEqual( [ '150', 'minutes', '\u2192 2 hrs 30 mins' ] );
            setCap( '45', 'minutes' );
            expect( capTotal() ).toBe( '\u2192 45 mins' );
            setCap( '4', 'hours' );
            expect( capTotal() ).toBe( '\u2192 4 hrs' );
            setCap( '', 'hours' );
            expect( capTotal() ).toBe( '' );
            setCap( '1.5', 'hours' );
            expect( capTotal() ).toBe( '\u2192 1 hr 30 mins' );
        } );

        it( 'should show them as two lines under LIMITS, the cap\u2019s unit inside its stepper', async () => {
            await openBlocking();
            await click( button( 'Add group' ) );
            const limits = groupForm().querySelector( '.group-limits' );
            expect( limits.querySelector( 'legend' ).textContent ).toBe( 'Limits' );
            const lines = [ ...limits.querySelectorAll( '.limit-line' ) ];
            expect( lines.map( line => line.textContent ) ).toEqual( [ 'Expires after\u2212+days', 'Holds at most\u2212+minshrs\u2192 2 hrs' ] );
            expect( capUnit().closest( '.stepper' ) ).toBe( capAmount().closest( '.stepper' ) );
        } );

        it( 'should step the expiry by a day, and the cap by 5 mins or half an hour, within their limits', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ { ...FUN, expiryDays: 2, capMinutes: 7 } ] } } );
            await click( groupRow( 'Fun' ) );
            const expiry = document.getElementById( 'group-expiryDays' );
            await click( named( '1 day less' ) );
            expect( expiry.value ).toBe( '1' );
            expect( named( '1 day less' ).disabled ).toBe( true );
            await click( named( '1 day more' ) );
            await click( named( '1 day more' ) );
            expect( expiry.value ).toBe( '3' );

            await click( named( '5 mins more' ) );
            expect( capAmount().value ).toBe( '10' );
            await click( named( '5 mins less' ) );
            await click( named( '5 mins less' ) );
            await click( named( '5 mins less' ) );
            expect( capAmount().value ).toBe( '1' );
            expect( named( '5 mins less' ).disabled ).toBe( true );

            setCap( '23.5', 'hours' );
            await click( named( '30 mins more' ) );
            expect( [ capAmount().value, named( '30 mins more' ).disabled ] ).toEqual( [ '24', true ] );
            await click( named( '30 mins less' ) );
            expect( [ capAmount().value, capTotal() ] ).toEqual( [ '23.5', '\u2192 23 hrs 30 mins' ] );
            expect( savedGroups()[ 0 ].capMinutes ).toBe( 7 );

            await save();
            expect( named( 'Earning groups' ).textContent ).toContain( 'Changes apply in' );
            expect( status() ).toBe( 'Applies in 1:00' );
        } );

        it( 'should take the cap in minutes or hours, and keep it in minutes', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await click( groupRow( 'Fun' ) );
            setCap( '90', 'minutes' );
            await save();
            expect( savedGroups()[ 0 ].capMinutes ).toBe( 90 );

            setCap( '1.75', 'hours' );
            await save();
            expect( named( 'Earning groups' ).textContent ).toContain( 'Changes apply in' );
            await click( named( 'Keep as it is Fun' ) );

            setCap( '1', 'hours' );
            await save();
            expect( savedGroups()[ 0 ].capMinutes ).toBe( 60 );
            expect( groupRow( 'Fun' ).textContent ).toContain( 'Holds 1 hr' );
        } );

        it( 'should refuse a cap or expiry out of range, or a part of a minute', async () => {
            await openBlocking();
            await click( button( 'Add group' ) );
            await fillGroup( { earn: 'a.example', spend: 'c.example', isSaving: false } );
            for ( const [ amount, unit ] of [ [ '0', 'minutes' ], [ '25', 'hours' ], [ '1.5', 'minutes' ], [ '', 'hours' ] ] ) {
                setCap( amount, unit );
                await save();
                expect( problem() ).toBe( 'Enter a cap from 1 min to 24 hrs, in whole minutes.' );
                expect( capAmount().getAttribute( 'aria-invalid' ) ).toBe( 'true' );
            }
            setCap( '24', 'hours' );
            type( document.getElementById( 'group-expiryDays' ), '0' );
            await save();
            expect( problem() ).toBe( 'Enter whole days from 1 to 365.' );
            expect( savedGroups() ).toBeUndefined();

            type( document.getElementById( 'group-expiryDays' ), '3' );
            await save();
            expect( savedGroups()[ 0 ] ).toEqual( expect.objectContaining( { expiryDays: 3, capMinutes: 1440 } ) );
        } );
    } );

    it( 'should refuse a site that is both an Earn site and a Spend site', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        await fillGroup( { earn: 'a.example', spend: 'a.example' } );
        expect( rowProblem( 'Earn sites' ) ).toContain( 'can\u2019t be both an Earn site and a Spend site' );
        expect( siteInputs( 'Earn sites' )[ 0 ].getAttribute( 'aria-invalid' ) ).toBe( 'true' );
        expect( savedGroups() ).toBeUndefined();
    } );

    it( 'should refuse an Earn site of another group, but allow its Spend sites', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( button( 'Add group' ) );
        await fillGroup( { name: 'Other', earn: 'learn.example', spend: 'c.example' } );
        expect( rowProblem( 'Earn sites' ) ).toContain( 'learn.example is already an Earn site in Fun' );
        expect( savedGroups() ).toHaveLength( 1 );

        await fillGroup( { name: 'Other', earn: 'other.example', spend: 'youtube.com/watch' } );
        expect( savedGroups().map( group => group.name ) ).toEqual( [ 'Fun', 'Other' ] );
    } );

    it( 'should refuse what isn\u2019t an address', async () => {
        await openBlocking();
        await click( button( 'Add group' ) );
        await fillGroup( { earn: 'learn.example\ntwo words' } );
        expect( rowProblem( 'Earn sites' ) ).toBe( '\u201ctwo words\u201d isn\u2019t an address.' );
        expect( siteInputs( 'Earn sites' ).map( input => input.getAttribute( 'aria-invalid' ) ) ).toEqual( [ 'false', 'true' ] );

        siteInputs( 'Earn sites' )[ 1 ].dispatchEvent( new Event( 'input', { bubbles: true } ) );
        expect( rowProblem( 'Earn sites' ) ).toBe( '' );
    } );

    it( 'should save an overlapping block without asking', async () => {
        await openBlocking( { synced: { blockedUrls: [ 'youtube.com' ] } } );
        await click( button( 'Add group' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch' } );
        expect( prompt() ).toBe( '' );
        expect( savedGroups() ).toHaveLength( 1 );
    } );

    it( 'should ask about a Spend site that is on the block list, and keep it hard-blocked', async () => {
        await openBlocking( { synced: { blockedUrls: [ 'youtube.com/watch' ] } } );
        await click( button( 'Add group' ) );
        await fillGroup( { earn: 'learn.example', spend: 'www.youtube.com/watch' } );
        expect( prompt() ).toContain( 'is on the block list, which hard-blocks it' );

        await click( button( 'Keep it hard-blocked' ) );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [] );
        expect( siteInputs( 'Spend sites' ).map( input => input.value ) ).toEqual( [ '' ] );
        await save();
        expect( prompt() ).toBe( '' );
        expect( extension.state.synced.blockedUrls ).toEqual( [ 'youtube.com/watch' ] );
    } );

    it( 'should wait before moving a site off the block list into a group', async () => {
        await openBlocking( { synced: { blockedUrls: [ 'youtube.com/watch' ] } } );
        await click( button( 'Add group' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch' } );
        await click( button( 'Make it a Spend site' ) );
        expect( named( 'Earning groups' ).textContent ).toContain( 'Adding in 1:00' );
        expect( status() ).toBe( 'Applies in 1:00' );
        expect( sent( 'removeUrl' ) ).toEqual( [] );

        await click( named( 'Don\u2019t add Fun' ) );
        expect( named( 'Earning groups' ).textContent ).toContain( 'No groups yet' );
        expect( savedGroups() ).toBeUndefined();
    } );

    it( 'should wait before a change that lets more time be spent, and apply a stricter one at once', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
        await click( groupRow( 'Fun' ) );
        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch\nreddit.com' } );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [ 'youtube.com/watch', 'reddit.com' ] );
        expect( status() ).toBe( 'Saved' );

        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch' } );
        expect( groupRow( 'Fun' ).closest( '.group-head' ).querySelector( '.chip-status' ).textContent ).toBe( 'Changes apply in 1:00' );
        expect( groupRow( 'Fun' ).querySelector( '.row-details' ) ).toBeNull();
        expect( named( 'Keep as it is Fun' ).className ).toBe( 'chip-keep' );
        expect( named( 'Keep as it is Fun' ).textContent ).toBe( 'Keep as it is' );
        expect( status() ).toBe( 'Applies in 1:00' );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [ 'youtube.com/watch', 'reddit.com' ] );

        await fillGroup( { earn: 'learn.example', spend: 'youtube.com/watch\nreddit.com\nx.example' } );
        expect( savedGroups()[ 0 ].spendSites ).toEqual( [ 'youtube.com/watch', 'reddit.com', 'x.example' ] );
        expect( named( 'Earning groups' ).textContent ).not.toContain( 'Changes apply in' );
        expect( status() ).toBe( 'Saved' );
    } );

    it( 'should have no on-page badge setting', async () => {
        await openBlocking();
        expect( document.body.textContent ).not.toMatch( /On-page badge|Reset position/ );
    } );

    it( 'should confirm before deleting a group and its balance', async () => {
        await openBlocking( { synced: { earnedTimeGroups: [ { ...FUN, spendSites: [] } ] } } );
        await click( groupRow( 'Fun' ) );
        await click( named( 'Delete Fun' ) );
        press( dialog(), 'Escape' );
        await settle();
        expect( savedGroups() ).toHaveLength( 1 );
        expect( groupForm().hidden ).toBe( false );

        await click( named( 'Delete Fun' ) );
        await answer( 'Delete' );
        expect( savedGroups() ).toEqual( [] );
        expect( groupForm() ).toBeNull();
    } );

    describe( 'adding to the block list', () => {
        it( 'should ask before hard-blocking a Spend site, and keep it when asked', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await blockSite( 'https://www.youtube.com/watch' );
            expect( prompt() ).toContain( 'youtube.com/watch is a Spend site in Fun' );
            expect( sent( 'addUrl' ) ).toEqual( [] );
            expect( document.getElementById( 'site-address' ).getAttribute( 'aria-invalid' ) ).not.toBe( 'true' );
            expect( document.activeElement ).toBe( button( 'Hard-block it' ) );

            await click( button( 'Keep it a Spend site' ) );
            expect( sent( 'addUrl' ) ).toEqual( [] );
            expect( document.getElementById( 'site-address' ).value ).toBe( 'https://www.youtube.com/watch' );
        } );

        it( 'should hard-block it and take it out of its groups when asked', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await blockSite( 'youtube.com/watch' );
            await click( button( 'Hard-block it' ) );
            expect( sent( 'addUrl' ) ).toEqual( [ { type: 'addUrl', url: 'youtube.com/watch', replaceGroupSites: true } ] );
            expect( document.getElementById( 'site-address' ) ).toBeNull();
        } );

        it( 'should block an overlapping rule without asking', async () => {
            await openBlocking( { synced: { earnedTimeGroups: [ FUN ] } } );
            await blockSite( 'youtube.com/shorts' );
            expect( prompt() ).toBe( '' );
            expect( sent( 'addUrl' ) ).toEqual( [ { type: 'addUrl', url: 'youtube.com/shorts', replaceGroupSites: false } ] );
        } );
    } );
} );
