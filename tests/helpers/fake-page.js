const WINDOW = { left: 0, top: 0, right: 800, bottom: 500 };

// Answers src/page-capture.js for a page that scrolls in one of its frames, so a capture can run without a browser.
function createFakePage( {
    scrollHeight = 1000,
    box = WINDOW,
    viewport = { width: 800, height: 500 },
    isWindow = true,
    startY = 0,
    maxY = Infinity,
    growTo = () => null,
    frameId = 0,
    title = 'Test Page',
    unreachable = [],
    answers = {}
} = {} ) {
    const page = { y: startY, scrollHeight, calls: [], endPartsHeight: 0 };
    const height = box.bottom - box.top;

    const own = {
        find: () => ( { hasScroller: true, title, backgroundColor: 'rgb(17, 24, 39)', devicePixelRatio: 1 } ),
        readArea() {
            page.scrollHeight = growTo( page ) ?? page.scrollHeight;
            return {
                viewport, box, contentTop: box.top, contentBottom: box.bottom, isWindow, isUsable: true,
                y: page.y, isAtEnd: page.y >= page.scrollHeight - height - 1, scrollHeight: page.scrollHeight
            };
        },
        showPart( { y } ) {
            page.y = Math.min( y, maxY, page.scrollHeight - height );
            return {};
        },
        showEnd: () => ( { height: page.endPartsHeight } ),
        findBarBelow: () => ( { isFound: false } )
    };
    const around = {
        find: () => ( { hasScroller: false, title: 'Host Page', backgroundColor: '#ffffff', devicePixelRatio: 1 } ),
        readArea: () => ( { viewport: { width: 800, height: 700 }, box: { ...WINDOW, bottom: 700 }, contentTop: 0, contentBottom: 700, isWindow: true, isUsable: true, y: 0, isAtEnd: true, scrollHeight: 700 } ),
        readFrame: () => ( {
            isFound: true,
            viewport: { width: 800, height: 700 },
            box: { left: 0, top: 100, right: viewport.width, bottom: 100 + viewport.height },
            visibleBox: { left: 0, top: 100, right: viewport.width, bottom: 100 + viewport.height }
        } ),
        showEnd: () => ( { height: 0 } ),
        findBarBelow: () => ( { isFound: false } )
    };

    page.execute = async ( { target, func, args = [], files } ) => {
        const [ id ] = target.frameIds;
        if ( unreachable.includes( id ) ) throw new Error( 'Cannot access frame' );
        const isCall = func?.name === 'callPageCapture';
        const name = files ? 'inject' : isCall ? args[ 0 ] : func.name;
        const callArgs = isCall ? args[ 1 ] : args;
        page.calls.push( { frameId: id, name, args: callArgs } );
        if ( !isCall ) return [ { result: {} } ];
        const answer = answers[ name ] ?? ( id === frameId ? own : around )[ name ];
        return [ { result: answer ? await answer( ...callArgs, id ) : {} } ];
    };
    page.getNames = () => page.calls.map( ( { name } ) => name );
    page.getFrames = name => page.calls.filter( call => call.name === name ).map( call => call.frameId );
    return page;
}

// The waits of a capture are for a real page, so tests run through them quickly.
function shortenWaits() {
    const { setTimeout: realSetTimeout } = global;
    jest.spyOn( global, 'setTimeout' ).mockImplementation( ( run, ms, ...args ) => realSetTimeout( run, ms / 100, ...args ) );
}

module.exports = { createFakePage, shortenWaits };
