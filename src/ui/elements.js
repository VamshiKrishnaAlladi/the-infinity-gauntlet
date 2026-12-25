const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const ICON_SHAPES = {
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    browser: '<rect x="3.500" y="5" width="17" height="14" rx="2"/><path d="M3.500 9.500h17"/>',
    check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
    down: '<path d="M7 10l5 5 5-5"/>',
    file: '<path d="M6 3.500h8l4 4v13H6z"/><path d="M14 3.500v4h4"/>',
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    up: '<path d="M7 14l5-5 5 5"/>'
};

export function createElement( tagName, { className, attributes = {}, children = [] } = {} ) {
    const element = document.createElement( tagName );
    if ( className ) element.className = className;
    for ( const [ name, value ] of Object.entries( attributes ) ) element.setAttribute( name, value );
    element.append( ...children );
    return element;
}

// Shapes are fixed markup from this codebase. Never pass text that came from a page.
function createSvg( shapes ) {
    const svg = document.createElementNS( SVG_NAMESPACE, 'svg' );
    svg.setAttribute( 'viewBox', '0 0 24 24' );
    svg.setAttribute( 'aria-hidden', 'true' );
    svg.innerHTML = shapes;
    return svg;
}

export function createIcon( name ) {
    const icon = createSvg( ICON_SHAPES[ name ] );
    icon.setAttribute( 'class', 'icon' );
    return icon;
}

export function createStone( tool ) {
    const stone = createElement( 'span', { className: 'stone', children: [ createSvg( tool.shapes ) ] } );
    stone.style.setProperty( '--tint', `var(--stone-${tool.stone})` );
    return stone;
}
