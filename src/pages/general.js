import { getToolList, isToolListKey, saveToolOrder } from '../tools/tool-list.js';
import { createButton } from '../ui/controls.js';
import { createElement, createIcon, createStone } from '../ui/elements.js';
import { createColumns, createProblemLine, createRow, createSection, createTextBlock, replaceRows } from '../ui/page-parts.js';
import { watchStorage } from '../utils/settings-store.js';

const SHORTCUTS_PAGE = 'chrome://extensions/shortcuts';

function createOrderSection( announce ) {
    const problem = createProblemLine();
    const list = createElement( 'ol', { className: 'box rows', attributes: { 'aria-label': 'Order in the popup' } } );
    let tools = [];

    function createMoveButton( index, step ) {
        const { tool } = tools[ index ];
        const direction = step < 0 ? 'up' : 'down';
        const button = createButton( {
            ariaLabel: `Move ${tool.name} ${direction}`,
            children: [ createIcon( direction ) ],
            onClick: () => move( index, step )
        } );
        button.classList.add( 'quiet', 'icon-only' );
        button.disabled = !tools[ index + step ];
        return button;
    }

    function show() {
        replaceRows( list, tools.map( ( { tool, isOn }, index ) => {
            const stone = createStone( tool );
            stone.classList.toggle( 'is-off', !isOn );
            return createRow( tool.id, [
                stone,
                createTextBlock( tool.name, isOn ? null : 'Off' ),
                createMoveButton( index, -1 ),
                createMoveButton( index, 1 )
            ] );
        } ) );
    }

    async function move( index, step ) {
        const previous = tools;
        const { tool } = tools[ index ];
        tools = [ ...tools ];
        tools.splice( index + step, 0, ...tools.splice( index, 1 ) );
        show();

        // At either end the button just pressed is switched off, so keep the focus on the same tool.
        const row = list.children[ index + step ];
        if ( !row.contains( document.activeElement ) ) row.querySelector( 'button:not(:disabled)' )?.focus();
        announce( `${tool.name} moved to place ${index + step + 1} of ${tools.length}.` );

        const isSaved = await problem.guard(
            () => saveToolOrder( tools.map( entry => entry.tool ) ), 'Couldn\u2019t save the order.'
        );
        if ( !isSaved ) {
            tools = previous;
            show();
        }
    }

    async function load() {
        const latest = await getToolList();
        const describe = entries => entries.map( ( { tool, isOn } ) => `${tool.id}:${isOn}` ).join();
        if ( describe( latest ) === describe( tools ) ) return;
        tools = latest;
        show();
    }

    const element = createSection( {
        title: 'Popup',
        description: 'The first six tools show as rows. The rest go under \u201cMore tools\u201d.',
        children: [ list, problem.element ]
    } );
    return { element, load };
}

function createShortcutsSection() {
    const problem = createProblemLine();
    const openShortcuts = createButton( {
        label: 'Open Chrome shortcuts',
        onClick: () => problem.guard(
            () => chrome.tabs.create( { url: SHORTCUTS_PAGE } ), 'Couldn\u2019t open Chrome\u2019s shortcuts page.'
        )
    } );
    const text = 'Set shortcuts for opening the popup and capturing a page in Chrome.';
    const row = createElement( 'div', {
        className: 'stacks',
        children: [ createElement( 'span', { className: 'grow', children: [ text ] } ), openShortcuts ]
    } );
    return createSection( {
        title: 'Keyboard shortcuts',
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ), problem.element ]
    } );
}

export async function mountPage( container, { signal, announce } ) {
    const order = createOrderSection( announce );
    await order.load();
    watchStorage( {
        isRelevant: isToolListKey,
        onChange: () => order.load().catch( error => console.error( 'Main page: Error reading the tool order:', error ) ),
        signal
    } );
    container.append( createColumns( [ order.element ], [ createShortcutsSection() ] ) );
}
