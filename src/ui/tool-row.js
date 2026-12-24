import { createButton } from './controls.js';
import { createElement, createIcon, createStone } from './elements.js';

function createSkeleton( width, height ) {
    const skeleton = createElement( 'span', { className: 'skeleton' } );
    skeleton.style.width = width;
    skeleton.style.height = height;
    return skeleton;
}

function createProgressBar( { label, value, max } ) {
    const fill = createElement( 'i' );
    fill.style.width = `${100 * value / max}%`;
    return createElement( 'div', {
        className: 'bar',
        attributes: {
            role: 'progressbar',
            'aria-label': label,
            'aria-valuemin': '0',
            'aria-valuemax': String( max ),
            'aria-valuenow': String( value )
        },
        children: [ fill ]
    } );
}

function createErrorStatus( { text, detail } ) {
    return createElement( 'span', {
        className: 'status bad small',
        attributes: { role: 'alert', title: detail || text },
        children: [
            createIcon( 'alert' ),
            createElement( 'span', { className: 'cut', children: [ text ] } ),
            ...( detail ? [ createElement( 'span', { className: 'sr', children: [ detail ] } ) ] : [] )
        ]
    } );
}

function createStatus( content ) {
    return createElement( 'span', { className: 'status small muted cut', children: [ content ].flat() } );
}

function createWho( tool, status ) {
    return createElement( 'a', {
        className: 'who',
        attributes: { href: chrome.runtime.getURL( tool.page ), target: '_blank' },
        children: [
            createStone( tool ),
            createElement( 'span', {
                className: 'grow',
                children: [ createElement( 'h2', { children: [ tool.name ] } ), status ]
            } )
        ]
    } );
}

export function createToolRow( tool ) {
    let status = createStatus( createSkeleton( '96px', '14px' ) );
    let progress = null;
    const control = createElement( 'div', {
        className: 'ctl',
        children: [ createSkeleton( '128px', '32px' ) ]
    } );
    const element = createElement( 'section', {
        className: 'trow',
        attributes: { 'aria-label': tool.name },
        children: [ createWho( tool, status ), control ]
    } );

    function setStatus( nextStatus ) {
        status.replaceWith( nextStatus );
        status = nextStatus;
    }

    function setControl( nextControl ) {
        const hadFocus = control.contains( document.activeElement );
        control.replaceChildren( nextControl );
        if ( hadFocus ) control.querySelector( 'button, a' )?.focus();
    }

    function setProgress( nextProgress ) {
        progress?.remove();
        progress = nextProgress && createProgressBar( nextProgress );
        if ( progress ) element.append( progress );
    }

    // Leaves out-of-date parts alone: only the parts named in `changes` are drawn again.
    function render( changes ) {
        if ( 'status' in changes ) setStatus( createStatus( changes.status ) );
        if ( 'error' in changes ) setStatus( createErrorStatus( changes.error ) );
        if ( 'control' in changes ) setControl( changes.control );
        if ( 'progress' in changes ) setProgress( changes.progress );
    }

    return { element, render };
}

// One tool's hold on its row until the popup moves to another page. After that every call is ignored,
// so a slow answer or an old countdown can't draw over the new page's status.
export function createRowView( tool, row, { signal, refresh, announce } ) {
    let isBusy = false;

    function render( changes ) {
        if ( !signal.aborted ) row.render( changes );
    }

    async function run( action, failureText ) {
        if ( isBusy || signal.aborted ) return false;
        isBusy = true;
        try {
            await action();
            return true;
        } catch ( error ) {
            console.error( `Popup: ${tool.name} action failed:`, error );
            render( { error: { text: failureText, detail: error.message } } );
            return false;
        } finally {
            isBusy = false;
        }
    }

    async function mount( context ) {
        try {
            await tool.mountPopupRow( { signal, render, run, refresh, announce }, context );
        } catch ( error ) {
            console.error( `Popup: ${tool.name} failed to load:`, error );
            render( {
                error: { text: 'Couldn\u2019t load', detail: error.message },
                control: createButton( { label: 'Try again', onClick: refresh } ),
                progress: null
            } );
        }
    }

    return { mount };
}
