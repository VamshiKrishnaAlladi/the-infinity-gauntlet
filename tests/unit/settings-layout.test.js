const fs = require( 'fs' );
const path = require( 'path' );
const { BODY, createExtension, settle } = require( '../helpers/main-page' );
const { installCanvas } = require( '../helpers/canvas' );

const SRC = path.join( __dirname, '../../src' );
const read = file => fs.readFileSync( path.join( SRC, file ), 'utf8' );

function listFiles( directory ) {
    return fs.readdirSync( path.join( SRC, directory ), { withFileTypes: true } ).flatMap( entry => {
        const relative = path.join( directory, entry.name );
        return entry.isDirectory() ? listFiles( relative ) : [ relative ];
    } );
}

// Every address of the settings page: the pages that aren't tools, each tool, and each tab of a tool.
const ROUTES = [ '#/overview', '#/general', '#/blocking', '#/appearance', '#/youtube', '#/screenshots', '#/screenshots/options' ];

describe( 'Settings page layout', () => {
    async function openRoute( hash ) {
        history.replaceState( null, '', `/${hash}` );
        createExtension( {
            synced: {
                blockedUrls: [ 'reddit.com' ],
                earnedTimeGroups: [ {
                    id: 'fun', name: 'Fun', earnSites: [ 'learn.example' ], spendSites: [ 'youtube.com' ],
                    earnMinutes: 1, spendMinutes: 1, expiryDays: 7, capMinutes: 120
                } ]
            }
        } );
        document.body.innerHTML = BODY;
        await jest.isolateModulesAsync( async () => {
            await require( '../../src/main' ).ready;
        } );
        await settle();
    }

    beforeEach( () => {
        jest.spyOn( console, 'error' ).mockImplementation( () => { } );
        installCanvas();
        window.scrollTo = jest.fn();
        URL.createObjectURL = jest.fn( () => 'blob:picture' );
        URL.revokeObjectURL = jest.fn();
    } );

    afterEach( () => jest.restoreAllMocks() );

    const describeHeader = () => {
        const column = document.querySelector( '#page > .col' );
        const header = column.firstElementChild;
        const [ mark, text ] = header.querySelector( '.phead' ).children;
        return {
            tag: header.tagName,
            mark: mark.classList.contains( 'stone' ),
            title: text.firstElementChild.tagName,
            underName: [ ...text.children ].slice( 1 ).filter( part => !part.matches( '.pending-chip' ) ).length,
            lines: header.querySelectorAll( 'p:not([role="alert"])' ).length
        };
    };

    it.each( ROUTES )( 'should start %s with the shared page header', async hash => {
        await openRoute( hash );
        expect( describeHeader() ).toEqual( { tag: 'HEADER', mark: true, title: 'H1', underName: 0, lines: 0 } );
    } );

    it.each( ROUTES )( 'should build every section head of %s the shared way', async hash => {
        await openRoute( hash );
        const heads = [ ...document.querySelectorAll( '#page .shead' ) ];
        for ( const head of heads ) {
            const [ text, action, ...rest ] = head.children;
            const [ name, description, ...more ] = text.children;
            expect( {
                parent: head.parentElement.className,
                text: text.className,
                name: name.tagName,
                description: description ? description.className : 'none',
                action: action ? action.className : 'none',
                rest: rest.length + more.length
            } ).toEqual( {
                parent: 'sec',
                text: 'shead-text',
                name: 'H2',
                description: description ? 'muted cut' : 'none',
                action: action ? 'shead-action' : 'none',
                rest: 0
            } );
        }
    } );

    // Single letters ("5 s", "2 h") and singular units beside any number but 1 ("5 min") are the forms replaced by
    // the shared formatter's "5 secs", "2 hrs" and "5 mins".
    it.each( ROUTES )( 'should write every duration on %s with short words, singular only for 1', async hash => {
        await openRoute( hash );
        const text = [ document.body.textContent, ...[ ...document.querySelectorAll( 'option' ) ].map( option => option.textContent ) ].join( ' | ' );
        expect( text.match( /\b\d+(?:\.\d+)?\s?(?:h|m|s)\b|\b(?!1 )\d+(?:\.\d+)? (?:min|hr|sec)\b/g ) ).toBeNull();
    } );

    it.each( ROUTES )( 'should put every row of %s in the shared rows box', async hash => {
        await openRoute( hash );
        for ( const rows of document.querySelectorAll( '#page .rows' ) ) expect( rows.className ).toBe( 'box rows' );
    } );

    // jsdom can't measure lines, so this checks what would start a second one: a block of text under the name, or a
    // name followed by anything but its details, a group's balance and a waiting change.
    it.each( ROUTES )( 'should keep every row of %s on one line', async hash => {
        await openRoute( hash );
        const rows = [
            ...[ ...document.querySelectorAll( '#page .rows > *' ) ].filter( row => !row.matches( '.site-card, .group-card' ) ),
            ...document.querySelectorAll( '#page .group-head' )
        ];
        for ( const row of rows ) {
            expect( [ row.textContent, row.querySelectorAll( 'p, br, div.grow, .detail, .small' ).length ] ).toEqual( [ row.textContent, 0 ] );
            for ( const name of row.querySelectorAll( '.row-name' ) ) {
                const line = name.parentElement;
                expect( {
                    line: line.className,
                    after: [ ...line.children ].slice( 1 ).filter( part => !part.matches( '.row-details, .head-balance, .pending-chip' ) ).length
                } ).toEqual( { line: line.matches( '.row-open' ) ? line.className : 'row-text', after: 0 } );
            }
        }
    } );

    it( 'should give the pages that aren\u2019t tools a plain mark, not a tool\u2019s colour', async () => {
        await openRoute( '#/general' );
        const mark = document.querySelector( '.phead > .stone' );
        expect( mark.className ).toBe( 'stone page-mark' );
        expect( mark.querySelector( '.icon' ).dataset.icon ).toBe( 'sliders' );
        expect( mark.style.getPropertyValue( '--tint' ) ).toBe( '' );
    } );
} );

describe( 'Shared settings parts', () => {
    // Settings pages build these only through the helpers in src/ui, so a change there reaches every page.
    const PAGE_SOURCES = [ 'main.js', ...listFiles( 'pages' ), ...listFiles( 'tools' ) ].filter( file => file.endsWith( '.js' ) );
    const BUILT_ONLY_BY_HELPERS = [
        [ 'rows box', /['"]box rows['"]/ ],
        [ 'filled pill choice', /variant:\s*'filled'/ ],
        [ 'icon-only button', /icon-only/ ],
        [ 'add button', /'add-item'/ ],
        [ 'section', /className:\s*'(sec|shead|shead-text|shead-action)'/ ],
        [ 'page header', /className:\s*'phead'|createElement\(\s*'h1'/ ],
        [ 'row name or details', /className:\s*'(row-name|row-details|row-text|choice-row)'/ ],
        [ 'switch', /className:\s*'switch'/ ]
    ];

    it.each( BUILT_ONLY_BY_HELPERS )( 'should build every %s with the shared helper', ( name, pattern ) => {
        const found = PAGE_SOURCES.filter( file => pattern.test( read( file ) ) );
        expect( found ).toEqual( [] );
    } );

    // The Appearance Default reads Light, Dark or Scheduled, and a site's own choice Default, Light or Dark.
    it( 'should call the dark mode schedule Scheduled and a site\u2019s own choice an override everywhere', () => {
        const sources = [ ...listFiles( 'tools' ), ...listFiles( 'pages' ), 'popup.js', 'main.js' ].filter( file => file.endsWith( '.js' ) );
        const found = sources.filter( file => /At night|at night|Only when (I|you) turn|set differently|'Auto'|Never dark/.test( read( file ) ) );
        expect( found ).toEqual( [] );
    } );

    it( 'should take every colour from a token', () => {
        for ( const file of [ 'main.css', 'ui/components.css' ] ) {
            const css = read( file ).replace( /url\("data:[^"]*"\)/g, '' );
            expect( [ file, css.match( /#[0-9a-f]{3,8}\b|\brgba?\(/gi ) ] ).toEqual( [ file, null ] );
        }
    } );

    it( 'should take every text size from a token', () => {
        // Two glyphs drawn with text, not text: the arrow between earn and spend sites and a stepper's minus and plus.
        const glyphSizes = [ '24px', '15px' ];
        for ( const file of [ 'main.css', 'ui/components.css' ] ) {
            const sizes = [ ...read( file ).matchAll( /font-size:\s*([^;]+);/g ) ].map( ( [ , size ] ) => size )
                .filter( size => !size.startsWith( 'var(--text-' ) && !glyphSizes.includes( size ) );
            expect( [ file, sizes ] ).toEqual( [ file, [] ] );
        }
    } );

    it( 'should never let a row\u2019s text or a row wrap onto a second line', () => {
        const css = read( 'main.css' );
        const rule = selector => css.match( new RegExp( `\\n${selector.replace( /[.>]/g, '\\$&' )} \\{([^}]*)\\}` ) )?.[ 1 ];
        expect( rule( '.row-text' ) ).toMatch( /display: flex;/ );
        expect( rule( '.row-name' ) ).toMatch( /white-space: nowrap;/ );
        expect( rule( '.row-details' ) ).toMatch( /white-space: nowrap;/ );
        expect( css.match( /\.rows > [^{]*\{[^}]*flex-wrap: wrap/g ) ).toBeNull();
        expect( css ).not.toMatch( /\.rows[^{]*\{[^}]*flex-direction: column/ );
    } );

    it( 'should let only a schedule\u2019s hours take a second line, and only in a narrow window', () => {
        const css = read( 'main.css' );
        const narrowStart = css.indexOf( '@media (max-width: 760px)' );
        const twoLineRows = [ ...css.matchAll( /\n\s*(\.rows > [^{]*)\{[^}]*display: grid;/g ) ]
            .map( match => [ match[ 1 ].trim(), match.index > narrowStart ] );
        expect( twoLineRows ).toEqual( [ [ '.rows > .choice-row:has(> .time-range:not([hidden]))', true ] ] );
    } );

    // jsdom can't measure, so this pins what makes every page's name and content start at the same height: a header
    // of one fixed height with its name centred on the mark, and a waiting change's chip that takes no room.
    it( 'should give every page header the same height, whatever it holds', () => {
        const css = read( 'main.css' );
        const phead = css.match( /\n\.phead \{([^}]*)\}/ )[ 1 ];
        expect( phead ).toMatch( /align-items: center;/ );
        expect( phead ).toMatch( /\bheight: var\(--page-head\);/ );
        expect( phead ).not.toMatch( /min-height/ );
        expect( css ).not.toMatch( /\.phead > \.grow \{[^}]*align-self/ );
        expect( css ).toMatch( /\n\.phead \.grow > \.pending-chip \{[^}]*position: absolute;[^}]*top: 100%;/ );
        expect( read( 'ui/page-parts.js' ) ).not.toMatch( /createPageHeader\( \{[^}]*description/ );
    } );

    it( 'should keep a section\u2019s description on its name\u2019s line, giving way before the name', () => {
        const css = read( 'main.css' );
        expect( css ).toMatch( /\n\.shead-text \{[^}]*display: flex;[^}]*align-items: baseline;[^}]*min-width: 0;/ );
        expect( css ).toMatch( /\n\.shead-text > h2 \{[^}]*flex: none;/ );
        expect( read( 'ui/components.css' ) ).toMatch( /\n\.cut \{[^}]*white-space: nowrap;/ );
    } );

    it( 'should centre a section\u2019s action on the line of its name', () => {
        const css = read( 'main.css' );
        expect( css ).toMatch( /\nh2 \{[^}]*line-height: var\(--heading-line\);/ );
        expect( css ).toMatch( /\n\.shead-action \{[^}]*align-items: center;[^}]*height: var\(--heading-line\);/ );
    } );
} );
