const { askInDialog } = require( '../../src/ui/dialog' );

describe( 'askInDialog', () => {
    const CHOICES = [
        { value: 'cancel', label: 'Cancel' },
        { value: 'discard', label: 'Discard' },
        { value: 'save', label: 'Save', variant: 'primary' }
    ];
    const dialog = () => document.querySelector( 'dialog.ask-dialog' );
    const buttons = () => [ ...dialog().querySelectorAll( 'button' ) ];

    function press( key, options = {} ) {
        document.activeElement.dispatchEvent( new KeyboardEvent( 'keydown', { key, bubbles: true, cancelable: true, ...options } ) );
    }

    afterEach( () => {
        document.body.innerHTML = '';
    } );

    it( 'should resolve to the chosen value, remove itself and give focus back', async () => {
        const opener = document.createElement( 'button' );
        document.body.append( opener );
        opener.focus();
        const answer = askInDialog( { title: 'Unsaved changes', text: 'It has changes.', choices: CHOICES, focusValue: 'save' } );
        expect( dialog().getAttribute( 'aria-modal' ) ).toBe( 'true' );
        expect( document.getElementById( dialog().getAttribute( 'aria-labelledby' ) ).textContent ).toBe( 'Unsaved changes' );
        expect( document.getElementById( dialog().getAttribute( 'aria-describedby' ) ).textContent ).toBe( 'It has changes.' );
        expect( document.activeElement.textContent ).toBe( 'Save' );

        buttons()[ 1 ].click();
        await expect( answer ).resolves.toBe( 'discard' );
        expect( dialog() ).toBeNull();
        expect( document.activeElement ).toBe( opener );
    } );

    it( 'should resolve to null on Esc', async () => {
        const answer = askInDialog( { title: 'Delete?', text: 'Sure?', choices: CHOICES } );
        expect( document.activeElement.textContent ).toBe( 'Cancel' );
        press( 'Escape' );
        await expect( answer ).resolves.toBeNull();
        expect( dialog() ).toBeNull();
    } );

    it( 'should leave out the text when there is none', async () => {
        const answer = askInDialog( { title: 'Delete \u201cFun\u201d?', choices: CHOICES } );
        expect( dialog().querySelector( 'p' ) ).toBeNull();
        expect( dialog().hasAttribute( 'aria-describedby' ) ).toBe( false );
        buttons()[ 0 ].click();
        await expect( answer ).resolves.toBe( 'cancel' );
    } );

    it( 'should keep Tab and Shift+Tab among its own buttons', () => {
        askInDialog( { title: 'Unsaved changes', text: 'It has changes.', choices: CHOICES, focusValue: 'save' } );
        press( 'Tab' );
        expect( document.activeElement.textContent ).toBe( 'Cancel' );
        press( 'Tab', { shiftKey: true } );
        expect( document.activeElement.textContent ).toBe( 'Save' );
        press( 'Tab', { shiftKey: true } );
        expect( document.activeElement.textContent ).toBe( 'Discard' );
    } );
} );
