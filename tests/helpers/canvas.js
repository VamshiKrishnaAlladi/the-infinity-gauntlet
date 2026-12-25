// jsdom has no drawing, so this records what would be drawn and turns every canvas into a small PNG blob.
function installCanvas( { width = 1000, height = 3000 } = {} ) {
    const drawn = [];
    const contexts = new WeakMap();

    function createContext( canvas ) {
        const saved = {};
        return new Proxy( saved, {
            get: ( target, name ) => {
                if ( name === 'canvas' ) return canvas;
                if ( name in target ) return target[ name ];
                return ( ...args ) => { drawn.push( { name, args, canvas, fillStyle: target.fillStyle, filter: target.filter } ); };
            }
        } );
    }

    jest.spyOn( HTMLCanvasElement.prototype, 'getContext' ).mockImplementation( function() {
        if ( !contexts.has( this ) ) contexts.set( this, createContext( this ) );
        return contexts.get( this );
    } );
    jest.spyOn( HTMLCanvasElement.prototype, 'toBlob' ).mockImplementation( function( callback, type ) {
        callback( new Blob( [ `${this.width}x${this.height}` ], { type } ) );
    } );
    const image = { width, height, close: jest.fn() };
    globalThis.createImageBitmap = jest.fn( async () => image );
    return { drawn, image, called: name => drawn.filter( call => call.name === name ) };
}

module.exports = { installCanvas };
