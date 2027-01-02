import { createElement } from '../ui/elements.js';
import { createSwitch } from '../ui/page-parts.js';
import { createPendingStatus } from '../ui/pending-chip.js';
import { cancelSlowChange, startSlowChange } from '../utils/slow-changes.js';
import { setToolOn } from './tool-list.js';

// The switch for a tool, and a chip for a tool that takes a while to turn off. Until then it stays on.
// `onPending` hears whether it is waiting to turn off, so the text the chip stands in for can hide.
export function createToolSwitch( tool, { problem, announce, signal, onPending } ) {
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
    const pending = createPendingStatus( {
        id,
        describe: ( _, time ) => [ createElement( 'b', { children: [ tool.name ] } ), ` turns off in ${time}` ],
        keepName: `Keep ${tool.name} on`,
        signal,
        onChange: onPending,
        returnFocus: () => input.focus()
    } );

    function show( isOn ) {
        if ( !isOn ) cancelSlowChange( id );
        input.checked = isOn;
    }

    return { input, pending, show };
}
