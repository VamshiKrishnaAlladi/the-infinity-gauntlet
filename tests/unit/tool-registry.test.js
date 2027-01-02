const fs = require( 'fs' );
const path = require( 'path' );
const { TOOLS } = require( '../../src/tools/registry' );
const { describeBlock } = require( '../../src/tools/blocking' );
const { describeBlockList } = require( '../../src/tools/blocking/entries' );
const { describeSitePreference } = require( '../../src/tools/appearance' );
const { describeAllSites } = require( '../../src/tools/appearance/settings' );
const { describeLibrary } = require( '../../src/tools/screenshots' );
const { formatSize } = require( '../../src/tools/screenshots/usage' );
const { describeFeatures } = require( '../../src/tools/youtube' );

const ROOT = path.join( __dirname, '../..' );

describe( 'Tool registry', () => {
    it( 'should list the tools in the order people see them', () => {
        expect( TOOLS.map( tool => tool.name ) ).toEqual( [ 'Blocking', 'Appearance', 'Screenshots', 'Video' ] );
    } );

    it( 'should give every tool its own id and drawing, and a colour that exists', () => {
        const tokens = fs.readFileSync( path.join( ROOT, 'src/ui/tokens.css' ), 'utf8' );
        expect( new Set( TOOLS.map( tool => tool.id ) ).size ).toBe( TOOLS.length );
        expect( new Set( TOOLS.map( tool => tool.shapes ) ).size ).toBe( TOOLS.length );
        for ( const tool of TOOLS ) expect( tokens ).toContain( `--stone-${tool.stone}:` );
    } );

    it( 'should link every tool to a page that exists', () => {
        for ( const tool of TOOLS ) {
            const [ file, address ] = tool.page.split( '#' );
            expect( fs.existsSync( path.join( ROOT, file ) ) ).toBe( true );
            if ( address ) expect( address ).toBe( `/${tool.id}` );
        }
    } );

    it( 'should give every tool a status and a page, and no line under its name', () => {
        for ( const tool of TOOLS ) {
            expect( tool ).not.toHaveProperty( 'description' );
            expect( typeof tool.describeStatus ).toBe( 'function' );
            for ( const page of tool.tabs || [ tool ] ) expect( typeof page.mountPage ).toBe( 'function' );
        }
    } );

    it.each( [
        [ 900, 'less than 1 MB' ], [ 52.4 * 1024 ** 2, '52 MB' ], [ 1.5 * 1024 ** 3, '1.5 GB' ]
    ] )( 'should show %i bytes as "%s"', ( bytes, text ) => {
        expect( formatSize( bytes ) ).toBe( text );
    } );

    it.each( [
        [ [ 'a.com', 'b.com', 'c.com/news', 'page:https://d.com/x' ], '3 sites, 1 page blocked' ],
        [ [ 'a.com' ], '1 site blocked' ],
        [ [ 'page:https://a.com/x', 'page:https://a.com/y' ], '2 pages blocked' ],
        [ [], 'Nothing blocked yet' ]
    ] )( 'should summarise the block list %j as "%s"', ( entries, text ) => {
        expect( describeBlockList( entries ) ).toBe( text );
    } );

    it.each( [
        [ [ 'page:https://a.com/x', 'a.com' ], 'Whole site blocked' ],
        [ [ 'page:https://a.com/x', 'a.com/x' ], 'This section is blocked' ],
        [ [ 'page:https://a.com/x' ], 'Only this page blocked' ]
    ] )( 'should describe the widest block in %j', ( entries, text ) => {
        expect( describeBlock( entries ) ).toBe( text );
    } );

    const night = { darkModeScheduleEnabled: true, darkModeStartTime: '19:00', darkModeEndTime: '07:30' };
    const day = new Date( 2026, 0, 1, 12, 0 );
    const evening = new Date( 2026, 0, 1, 22, 0 );

    it.each( [
        [ night, 'auto', day, 'Dark from 7 PM' ],
        [ night, 'auto', evening, 'Dark until 7:30 AM' ],
        [ { alwaysDarkMode: true }, 'auto', day, 'Dark on every site' ],
        [ {}, 'auto', day, 'Dark mode is off' ],
        [ night, 'on', day, 'Always dark here' ],
        [ night, 'off', evening, 'Never dark here' ]
    ] )( 'should describe %j with %s at %s as "%s"', ( settings, preference, date, text ) => {
        expect( describeSitePreference( settings, preference, date ) ).toBe( text );
    } );

    it( 'should describe dark mode for all sites', () => {
        expect( describeAllSites( night ) ).toBe( 'Dark from 7 PM to 7:30 AM' );
        expect( describeAllSites( { alwaysDarkMode: true } ) ).toBe( 'Dark on every site' );
        expect( describeAllSites( { ...night, darkModeEndTime: '19:00' } ) ).toBe( 'Dark on every site' );
        expect( describeAllSites( {} ) ).toBe( 'Only when you turn it on' );
    } );

    it( 'should describe the library and the video switches', () => {
        expect( describeLibrary( 0 ) ).toBe( 'No screenshots yet' );
        expect( describeLibrary( 8 ) ).toBe( '8 in library' );
        expect( describeFeatures( {} ) ).toBe( 'No Shorts on Home' );
        expect( describeFeatures( { youtubeMiniPlayer: false } ) ).toBe( 'No Shorts on Home' );
        expect( describeFeatures( { youtubeHideShortsElsewhere: true } ) ).toBe( 'No Shorts' );
        expect( describeFeatures( { youtubeHideShorts: false, youtubeHideShortsElsewhere: true, youtubeMiniPlayer: false } ) ).toBe( 'Shorts only on Home' );
        expect( describeFeatures( { youtubeHideShorts: false } ) ).toBe( 'Mini player on' );
        expect( describeFeatures( { youtubeHideShorts: false, youtubeMiniPlayer: false } ) ).toBe( 'Nothing changed' );
    } );
} );
