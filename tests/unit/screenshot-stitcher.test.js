const {
    findBestVisualOverlapHeight,
    getCapturedContentHeight,
    getCropAfterSkippingOverlap,
    getCropWithVisualOverlapFallback,
    getDrawnUntilY,
    getElementScrollBottomChromeCrop,
    getEndPartsCrop,
    getInitialElementScrollCrop,
    getStitchCanvasContext,
    getTileCrop
} = require( '../../src/screenshot-stitcher' );

describe( 'Screenshot Stitcher Module', () => {
    function makeRowData( rowIds, width ) {
        const data = new Uint8ClampedArray( rowIds.length * width * 4 );
        rowIds.forEach( ( rowId, y ) => {
            for ( let x = 0; x < width; x++ ) {
                const offset = ( y * width + x ) * 4;
                data[ offset ] = ( rowId * 7 + x * 3 ) % 255;
                data[ offset + 1 ] = ( rowId * 11 + x * 5 ) % 255;
                data[ offset + 2 ] = ( rowId * 13 + x * 7 ) % 255;
                data[ offset + 3 ] = 255;
            }
        } );
        return data;
    }

    it( 'should use actual captured image height for window-scroll tile crops', () => {
        const metrics = {
            devicePixelRatio: 1,
            viewportWidth: 800,
            viewportHeight: 700,
            captureViewportHeight: 700,
            scrollHeight: 1200,
            captureScrollHeight: 1200,
            usesElementScroll: false
        };
        const image = {
            width: 800,
            height: 560
        };

        const crop = getTileCrop( { x: 0, y: 300 }, metrics, image, 560 );

        expect( getCapturedContentHeight( metrics, image ) ).toBe( 560 );
        expect( crop ).toEqual( expect.objectContaining( {
            sourceY: 260,
            sourceHeight: 300,
            destinationY: 560,
            destinationHeight: 300
        } ) );
    } );

    it( 'should create stitch canvas context optimized for readback', () => {
        const context = {
            imageSmoothingEnabled: true
        };
        const canvas = {
            getContext: jest.fn( () => context )
        };

        expect( getStitchCanvasContext( canvas ) ).toBe( context );
        expect( canvas.getContext ).toHaveBeenCalledWith( '2d', {
            willReadFrequently: true
        } );
        expect( context.imageSmoothingEnabled ).toBe( false );
    } );

    it( 'should use actual captured scroll-container height for element-scroll tile crops', () => {
        const metrics = {
            devicePixelRatio: 1,
            viewportWidth: 1000,
            viewportHeight: 800,
            captureViewportHeight: 700,
            scrollContainerTop: 50,
            scrollContainerBottom: 750,
            scrollContainerLeft: 0,
            scrollContainerRight: 1000,
            scrollHeight: 1650,
            captureScrollHeight: 1600,
            usesElementScroll: true
        };
        const image = {
            width: 1000,
            height: 690
        };

        const crop = getTileCrop( { x: 0, y: 300 }, metrics, image, 640 );

        expect( getCapturedContentHeight( metrics, image ) ).toBe( 640 );
        expect( crop ).toEqual( expect.objectContaining( {
            sourceY: 390,
            sourceHeight: 300,
            destinationY: 690,
            destinationHeight: 300
        } ) );
        expect( getDrawnUntilY( crop, metrics ) ).toBe( 940 );
    } );

    it( 'should find the visual overlap when geometry is slightly wrong', () => {
        const width = 32;
        const previousRows = Array.from( { length: 60 }, ( _, index ) => index + 40 );
        const currentRows = Array.from( { length: 60 }, ( _, index ) => index + 70 );

        const overlap = findBestVisualOverlapHeight( {
            previousData: makeRowData( previousRows, width ),
            currentData: makeRowData( currentRows, width ),
            width,
            previousHeight: previousRows.length,
            currentHeight: currentRows.length,
            expectedOverlap: 22,
            minOverlap: 10,
            maxOverlap: 50,
            searchRadius: 20,
            maxAverageDiff: 1
        } );

        expect( overlap ).toBe( 30 );
    } );

    it( 'should reject far visual matches in repetitive content', () => {
        const width = 32;
        const previousRows = Array.from( { length: 140 }, ( _, index ) => index + 100 );
        const currentRows = Array.from( { length: 140 }, ( _, index ) => index + 180 );

        const overlap = findBestVisualOverlapHeight( {
            previousData: makeRowData( previousRows, width ),
            currentData: makeRowData( currentRows, width ),
            width,
            previousHeight: previousRows.length,
            currentHeight: currentRows.length,
            expectedOverlap: 32,
            minOverlap: 10,
            maxOverlap: 120,
            searchRadius: 100,
            maxDeviation: 24,
            maxAverageDiff: 1
        } );

        expect( overlap ).toBeNull();
    } );

    it( 'should not visually match low-information bands', () => {
        const width = 32;
        const height = 60;
        const flatData = new Uint8ClampedArray( width * height * 4 );

        const overlap = findBestVisualOverlapHeight( {
            previousData: flatData,
            currentData: flatData,
            width,
            previousHeight: height,
            currentHeight: height,
            expectedOverlap: 30,
            minOverlap: 10,
            maxOverlap: 50,
            searchRadius: 20,
            maxAverageDiff: 1
        } );

        expect( overlap ).toBeNull();
    } );

    it( 'should convert a visual overlap into a crop at the stitched boundary', () => {
        const crop = {
            sourceX: 0,
            sourceY: 50,
            sourceWidth: 100,
            sourceHeight: 300,
            destinationX: 0,
            destinationY: 250,
            destinationWidth: 100,
            destinationHeight: 300
        };

        expect( getCropAfterSkippingOverlap( crop, 80, 620, {
            devicePixelRatio: 1,
            usesElementScroll: true,
            scrollContainerTop: 50
        } ) ).toEqual( {
            sourceX: 0,
            sourceY: 130,
            sourceWidth: 100,
            sourceHeight: 220,
            destinationX: 0,
            destinationY: 670,
            destinationWidth: 100,
            destinationHeight: 220
        } );
    } );

    it( 'should reject a final visual-overlap crop that clips page bottom', () => {
        const crop = {
            sourceX: 0,
            sourceY: 0,
            sourceWidth: 100,
            sourceHeight: 300,
            destinationX: 0,
            destinationY: 500,
            destinationWidth: 100,
            destinationHeight: 300
        };

        expect( getCropAfterSkippingOverlap( crop, 120, 620, {
            devicePixelRatio: 1,
            usesElementScroll: false
        }, 900 ) ).toBeNull();

        expect( getCropAfterSkippingOverlap( crop, 20, 620, {
            devicePixelRatio: 1,
            usesElementScroll: false
        }, 900 ) ).toEqual( expect.objectContaining( {
            sourceY: 20,
            sourceHeight: 280,
            destinationY: 620,
            destinationHeight: 280
        } ) );
    } );

    it( 'should fall back to geometry crop when final visual crop is rejected', () => {
        const geometryCrop = {
            sourceX: 0,
            sourceY: 100,
            sourceWidth: 100,
            sourceHeight: 300,
            destinationX: 0,
            destinationY: 600,
            destinationWidth: 100,
            destinationHeight: 300
        };
        const fullTileCrop = {
            sourceX: 0,
            sourceY: 0,
            sourceWidth: 100,
            sourceHeight: 400,
            destinationX: 0,
            destinationY: 500,
            destinationWidth: 100,
            destinationHeight: 400
        };

        expect( getCropWithVisualOverlapFallback(
            geometryCrop,
            fullTileCrop,
            250,
            600,
            {
                devicePixelRatio: 1,
                usesElementScroll: false
            },
            900
        ) ).toBe( geometryCrop );
    } );

    describe( 'a scrolling area that is only part of the window', () => {
        const metrics = {
            devicePixelRatio: 2, viewportWidth: 1000, viewportHeight: 800, captureScrollHeight: 2000, usesElementScroll: true,
            scrollContainerLeft: 200, scrollContainerTop: 100, scrollContainerRight: 1000, scrollContainerBottom: 750
        };
        const image = { width: 2000, height: 1600 };

        it( 'should take each piece from where the area was, and draw it where the area started', () => {
            const tile = { x: 0, y: 500, area: { left: 210, top: 60, right: 1000, bottom: 750 } };
            expect( getCapturedContentHeight( metrics, image, tile ) ).toBe( 690 );
            expect( getTileCrop( tile, metrics, image, 600 ) ).toEqual( expect.objectContaining( {
                sourceX: 420, sourceY: 320, sourceWidth: 1580, sourceHeight: 1180, destinationX: 400, destinationY: 1400
            } ) );
        } );

        it( 'should not repeat what is beside the area under the last piece', () => {
            expect( getElementScrollBottomChromeCrop( { y: 1350 }, metrics, image ) ).toEqual( expect.objectContaining( {
                sourceX: 400, sourceY: 1500, sourceWidth: 1600, sourceHeight: 100, destinationX: 400, destinationY: 4200
            } ) );
            expect( getInitialElementScrollCrop( metrics, image, 3 ).sourceHeight ).toBe( 1600 );
        } );

        it( 'should move a bar that runs under everything to the end', () => {
            const withBar = { ...metrics, hasBarBelow: true };
            expect( getElementScrollBottomChromeCrop( { y: 1350 }, withBar, image ) ).toEqual( expect.objectContaining( { sourceX: 0, sourceWidth: 2000, destinationX: 0 } ) );
            expect( getInitialElementScrollCrop( withBar, image, 3 ).sourceHeight ).toBe( 1500 );
            expect( getInitialElementScrollCrop( withBar, image, 1 ).sourceHeight ).toBe( 1600 );
        } );

        it( 'should draw a bar at the end whole, even when the last piece adds less than its height', () => {
            const crop = getEndPartsCrop( { x: 0, y: 1350, endPartsHeight: 60 }, metrics, image );
            expect( crop ).toEqual( expect.objectContaining( { sourceY: ( 750 - 60 ) * 2, sourceHeight: 120, destinationY: ( 2100 - 60 ) * 2 } ) );
            expect( getEndPartsCrop( { x: 0, y: 1350 }, metrics, image ) ).toBeNull();
        } );
    } );
} );
