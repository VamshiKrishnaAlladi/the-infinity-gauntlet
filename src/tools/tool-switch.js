import { createPendingBar } from '../ui/pending-bar.js';
import { createSwitch } from '../ui/page-parts.js';
import { cancelSlowChange, startSlowChange } from '../utils/slow-changes.js';
import { setToolOn } from './tool-list.js';

// The switch for a tool, and a bar for a tool that takes a while to turn off. Until then it stays on.
export function createToolSwitch( tool, { problem, announce, signal } ) {
    const id = `turn-off:${tool.id}`;
    const save = isOn => problem.guard( () => setToolOn( tool, isOn ), `Couldn\u2019t switch ${tool.name}.` );

    async function turnOff() {
        if ( await save( false ) ) announce( `${tool.name} is off.` );
    }

    const input = createSwitch( {
        label: tool.name,
        checked: true,
        async onChange( isOn ) {
            if ( isOn || !tool.turnOffSeconds ) return save( isOn );
            startSlowChange( id, { seconds: tool.turnOffSeconds, apply: turnOff } );
            announce( `${tool.name} turns off in ${tool.turnOffSeconds} seconds.` );
            return false;
        }
    } );
    const pendingBar = createPendingBar( {
        id, describe: () => `${tool.name} turns off`, signal, returnFocus: () => input.focus()
    } );

    function show( isOn ) {
        if ( !isOn ) cancelSlowChange( id );
        input.checked = isOn;
    }

    return { input, pendingBar, show };
}
