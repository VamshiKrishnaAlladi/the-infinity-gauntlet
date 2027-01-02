const { createAddButton, createIconButton, createPillChoice } = require( '../../src/ui/controls' );
const { createElement, createPageMark } = require( '../../src/ui/elements' );
const {
    createActionRow, createChoiceRow, createPageHeader, createRowDetails, createRowName, createRowText, createRowsBox, createSection,
    createSettingRow
} = require( '../../src/ui/page-parts' );

const shape = element => ( {
    tag: element.tagName.toLowerCase(),
    className: element.getAttribute( 'class' ) || '',
    children: [ ...element.children ].map( shape )
} );

describe( 'Shared page parts', () => {
    it( 'should build a page header as mark, name with its waiting change, then control and problem', () => {
        const header = createPageHeader( {
            mark: createPageMark( 'home' ),
            title: 'Overview',
            pending: createElement( 'span', { className: 'pending-chip' } ),
            control: createElement( 'label', { className: 'on' } ),
            problem: createElement( 'p', { attributes: { role: 'alert' } } )
        } );
        expect( header.querySelector( 'h1' ).getAttribute( 'tabindex' ) ).toBe( '-1' );
        expect( shape( header ) ).toEqual( { tag: 'header', className: '', children: [
            { tag: 'div', className: 'phead', children: [
                { tag: 'span', className: 'stone page-mark', children: [ { tag: 'svg', className: 'icon', children: [ expect.anything() ] } ] },
                { tag: 'div', className: 'grow', children: [
                    { tag: 'h1', className: '', children: [] }, { tag: 'span', className: 'pending-chip', children: [] }
                ] },
                { tag: 'label', className: 'on', children: [] }
            ] },
            { tag: 'p', className: '', children: [] }
        ] } );
    } );

    it( 'should leave out a header\u2019s control, pending chip and problem when there are none', () => {
        const header = createPageHeader( { mark: createPageMark( 'home' ), title: 'General' } );
        expect( header.children ).toHaveLength( 1 );
        expect( header.querySelector( '.phead' ).children ).toHaveLength( 2 );
        expect( header.querySelector( '.grow' ).children ).toHaveLength( 1 );
    } );

    it( 'should put a section\u2019s action in the slot that is as tall as its name', () => {
        const button = createAddButton( { label: 'Add site', onClick: () => { } } );
        const section = createSection( { title: 'Blocked sites', action: button, children: [ createRowsBox() ] } );
        expect( section.querySelector( '.shead > .shead-action' ).firstChild ).toBe( button );
        expect( createSection( { title: 'Plain', children: [] } ).querySelector( '.shead-action' ) ).toBeNull();
    } );

    it( 'should put a section\u2019s description on its name\u2019s line', () => {
        const section = createSection( { title: 'Dark mode', description: 'What happens on sites set to Auto.', children: [] } );
        expect( [ ...section.querySelector( '.shead > .shead-text' ).children ].map( part => [ part.tagName, part.className, part.textContent ] ) )
            .toEqual( [ [ 'H2', '', 'Dark mode' ], [ 'P', 'muted cut', 'What happens on sites set to Auto.' ] ] );
        expect( createSection( { title: 'Plain', children: [] } ).querySelector( '.shead-text' ).children ).toHaveLength( 1 );
    } );


    it( 'should build a rows box with its tag and name', () => {
        const row = createElement( 'li' );
        const box = createRowsBox( { tag: 'ul', label: 'Sites', rows: [ row ] } );
        expect( [ box.tagName, box.className, box.getAttribute( 'aria-label' ) ] ).toEqual( [ 'UL', 'box rows', 'Sites' ] );
        expect( box.firstChild ).toBe( row );
        expect( createRowsBox().getAttributeNames() ).toEqual( [ 'class' ] );
    } );

    it( 'should give a row\u2019s name its tooltip and its details their own class', () => {
        const name = createRowName( 'Docs and tutorials' );
        expect( [ name.className, name.title, name.textContent ] ).toEqual( [ 'row-name', 'Docs and tutorials', 'Docs and tutorials' ] );
        const details = createRowDetails( [ 'Earned ', createElement( 'b', { children: [ '5 min' ] } ) ] );
        expect( [ details.className, details.textContent ] ).toEqual( [ 'row-details', 'Earned 5 min' ] );
    } );

    it( 'should build a setting row as a label around its lead, text and control', () => {
        const input = createElement( 'input', { attributes: { type: 'checkbox' } } );
        const row = createSettingRow( { lead: input, title: 'Always', description: 'Every page.' } );
        expect( [ row.tagName, row.className, row.firstChild ] ).toEqual( [ 'LABEL', '', input ] );
        expect( [ ...row.querySelector( '.row-text' ).children ].map( part => [ part.className, part.textContent ] ) ).toEqual( [
            [ 'row-name', 'Always' ], [ 'row-details', 'Every page.' ]
        ] );
        expect( createSettingRow( { title: 'Plain', control: createElement( 'input' ) } ).hasAttribute( 'class' ) ).toBe( false );
    } );

    it( 'should put a row\u2019s details beside its name, with anything after them', () => {
        const pending = createElement( 'button', { className: 'pending-chip' } );
        const text = createRowText( { title: 'Length of the wait', details: [ 'Whole ', 'minutes' ], after: [ pending ] } );
        expect( [ ...text.children ].map( part => [ part.tagName, part.className, part.textContent ] ) ).toEqual( [
            [ 'H3', 'row-name', 'Length of the wait' ], [ 'SPAN', 'row-details', 'Whole minutes' ], [ 'BUTTON', 'pending-chip', '' ]
        ] );
        expect( createRowText( { title: 'Alone', tag: 'span' } ).children ).toHaveLength( 1 );
        expect( createRowText( { title: 'Alone', tag: 'span' } ).firstChild.tagName ).toBe( 'SPAN' );
    } );

    it( 'should keep details that must be read whole, and reuse details already built', () => {
        expect( createRowText( { title: 'reddit.com', details: '4:59', isWhole: true } ).lastChild.className ).toBe( 'row-details whole' );
        const built = createRowDetails( [ 'Off' ] );
        expect( createRowText( { title: 'Video', details: built } ).lastChild ).toBe( built );
    } );

    it( 'should show a row\u2019s whole name or details on hover only when they are cut short', () => {
        const text = createRowText( { title: 'A long name', details: 'Long details' } );
        const [ name, details ] = text.children;
        Object.defineProperties( name, { scrollWidth: { value: 200 }, clientWidth: { value: 120 } } );
        Object.defineProperties( details, { scrollWidth: { value: 80 }, clientWidth: { value: 80 } } );
        details.title = 'stale';
        name.dispatchEvent( new Event( 'pointerenter' ) );
        details.dispatchEvent( new Event( 'pointerenter' ) );
        expect( [ name.title, details.hasAttribute( 'title' ) ] ).toEqual( [ 'A long name', false ] );
    } );

    it( 'should build a choice row as its text then its control', () => {
        const control = createElement( 'div' );
        const row = createChoiceRow( { title: 'Redaction style', details: 'Solid is safest.', control } );
        expect( [ row.className, row.firstChild.className, row.lastChild ] ).toEqual( [ 'choice-row', 'row-text', control ] );
    } );

    it( 'should put what a choice needs, such as a schedule\u2019s hours, before its pill at the end of the row', () => {
        const hours = createElement( 'div' );
        const pill = createElement( 'div' );
        const row = createChoiceRow( { title: 'Default', control: [ hours, pill ] } );
        expect( [ ...row.children ].slice( 1 ) ).toEqual( [ hours, pill ] );
    } );

    it( 'should keep an action row\u2019s text apart from its button', () => {
        const button = createElement( 'button' );
        const row = createActionRow( { text: 'Set shortcuts', control: button } );
        expect( [ row.tagName, row.className, row.firstChild.textContent, row.lastChild ] ).toEqual( [ 'DIV', 'stacks', 'Set shortcuts', button ] );
    } );
} );

describe( 'Shared controls', () => {
    it( 'should build an icon-only button with a name', () => {
        const onClick = jest.fn();
        const button = createIconButton( { label: 'Remove x.com', icon: 'trash', onClick } );
        button.click();
        expect( [ button.className, button.getAttribute( 'aria-label' ), button.querySelector( '.icon' ).dataset.icon ] )
            .toEqual( [ 'btn quiet icon-only', 'Remove x.com', 'trash' ] );
        expect( onClick ).toHaveBeenCalled();
        expect( createIconButton( { label: 'Delete', icon: 'trash', isDanger: true } ).className ).toBe( 'btn quiet icon-only danger' );
    } );

    it( 'should build an add button as a plus and its text', () => {
        const button = createAddButton( { label: 'Add group', ariaLabel: 'Add a group' } );
        expect( [ button.className, button.textContent, button.getAttribute( 'aria-label' ), button.querySelector( '.icon' ).dataset.icon ] )
            .toEqual( [ 'btn add-item', 'Add group', 'Add a group', 'plus' ] );
    } );

    it( 'should build every settings choice as a filled pill', () => {
        const choice = createPillChoice( {
            label: 'Length', options: [ { value: 'short', label: 'Short' }, { value: 'long', label: 'Long' } ], selected: 'long', onSelect: jest.fn()
        } );
        expect( choice.className ).toBe( 'seg filled' );
        expect( choice.querySelector( '[aria-pressed="true"]' ).textContent ).toBe( 'Long' );
    } );
} );
