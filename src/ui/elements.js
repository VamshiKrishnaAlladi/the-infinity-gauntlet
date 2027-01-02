const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const ICON_SHAPES = {
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
    browser: '<rect x="3.500" y="5" width="17" height="14" rx="2"/><path d="M3.500 9.500h17"/>',
    check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
    close: '<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>',
    collapse: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><path d="M9.500 4.500v15M16 9.500l-2.500 2.500 2.500 2.500"/>',
    copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M15.500 8.500v-4h-11v11h4"/>',
    cursor: '<path d="M6 4l12 7-5 1.500L10.500 18z"/>',
    dots: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>',
    down: '<path d="M7 10l5 5 5-5"/>',
    expand: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><path d="M9.500 4.500v15M13.500 9.500l2.500 2.500-2.500 2.500"/>',
    file: '<path d="M6 3.500h8l4 4v13H6z"/><path d="M14 3.500v4h4"/>',
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    left: '<path d="M14.500 6l-6 6 6 6"/>',
    marker: '<path d="M5 20h14M8 15l8-9 3 3-8 8H8z"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
    pen: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    redact: '<rect x="4" y="8" width="16" height="8" fill="currentColor"/>',
    redo: '<path d="M16 6l4 4-4 4M20 10H10a5 5 0 0 0 0 10h3"/>',
    right: '<path d="M9.500 6l6 6-6 6"/>',
    save: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    undo: '<path d="M8 6L4 10l4 4M4 10h10a5 5 0 0 1 0 10h-3"/>',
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
    icon.dataset.icon = name;
    return icon;
}

// The mark of a page that isn't a tool: the same size and place as a tool's stone, without its colour.
export function createPageMark( iconName ) {
    return createElement( 'span', { className: 'stone page-mark', children: [ createIcon( iconName ) ] } );
}

export function createStone( tool ) {
    const stone = createElement( 'span', { className: 'stone', children: [ createSvg( tool.shapes ) ] } );
    stone.style.setProperty( '--tint', `var(--stone-${tool.stone})` );
    return stone;
}
