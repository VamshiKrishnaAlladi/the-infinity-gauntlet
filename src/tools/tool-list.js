import '../utils/tool-state.js';
import { readSettings, saveSettings } from '../utils/settings-store.js';
import { TOOLS } from './registry.js';

const { getToolKey, isToolEnabled } = globalThis.InfinityGauntletToolState;
const TOOL_ORDER_KEY = 'toolOrder';

// A tool added in an update has no saved place yet, so it goes last.
export function orderTools( tools, savedOrder ) {
    const ids = Array.isArray( savedOrder ) ? savedOrder : [];
    const getPlace = tool => ( ids.includes( tool.id ) ? ids.indexOf( tool.id ) : ids.length );
    return [ ...tools ].sort( ( a, b ) => getPlace( a ) - getPlace( b ) );
}

// Every tool in the person's order, each with whether it is switched on.
export async function getToolList() {
    const defaults = { [ TOOL_ORDER_KEY ]: [] };
    for ( const tool of TOOLS ) defaults[ getToolKey( tool.id ) ] = true;
    const settings = await readSettings( defaults );
    return orderTools( TOOLS, settings[ TOOL_ORDER_KEY ] )
        .map( tool => ( { tool, isOn: isToolEnabled( settings, tool.id ) } ) );
}

export function saveToolOrder( tools ) {
    return saveSettings( { [ TOOL_ORDER_KEY ]: tools.map( tool => tool.id ) } );
}

export function setToolOn( tool, isOn ) {
    return saveSettings( { [ getToolKey( tool.id ) ]: isOn } );
}

export function isToolListKey( key ) {
    return key === TOOL_ORDER_KEY || TOOLS.some( tool => getToolKey( tool.id ) === key );
}
