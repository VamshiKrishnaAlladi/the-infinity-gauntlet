// Answers each in-page dialog as it opens, the way a mocked window.confirm did: with the labels given to `answerNext`
// in turn, and otherwise with the last button, the one that goes ahead. `asked` keeps each dialog's title and text.
function autoAnswerDialogs() {
    const queue = [];
    const asked = [];
    const observer = new MutationObserver( () => {
        const dialog = document.querySelector( 'dialog.ask-dialog:not([data-answered])' );
        if ( !dialog ) return;
        dialog.dataset.answered = 'true';
        asked.push( [ dialog.querySelector( 'h2' ).textContent, dialog.querySelector( 'p' )?.textContent ?? null ] );
        const buttons = [ ...dialog.querySelectorAll( 'button' ) ];
        const label = queue.shift();
        ( label ? buttons.find( button => button.textContent === label ) : buttons.at( -1 ) ).click();
    } );
    observer.observe( document.body, { childList: true } );
    return { answerNext: label => queue.push( label ), asked, stop: () => observer.disconnect() };
}

module.exports = { autoAnswerDialogs };
