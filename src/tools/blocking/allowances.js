import { createButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { formatClock, startCountdown } from '../../utils/countdown.js';
import { requestFromWorker } from '../worker-request.js';

export const ALLOWANCES_KEY = 'allowedUntil';

export async function getAllowances() {
    return ( await requestFromWorker( { type: 'getAllowances' } ) ).allowances;
}

function endAllowance( { key } ) {
    return requestFromWorker( { type: 'endBypass', key } );
}

export function createClock( allowance, { signal, onEnded } ) {
    const clock = createElement( 'b', { className: 'num' } );
    startCountdown( {
        expiresAt: allowance.expiresAt,
        signal,
        onSecond: remaining => { clock.textContent = formatClock( remaining ); },
        onEnd: () => endAllowance( allowance ).catch( () => { } ).then( onEnded )
    } );
    return clock;
}

export function createEndButton( name, allowance, { problem, announce, onEnded } ) {
    return createButton( {
        label: 'End now',
        ariaLabel: `End access to ${name} now`,
        async onClick() {
            const isEnded = await problem.guard( () => endAllowance( allowance ), 'Couldn\u2019t end it.' );
            if ( !isEnded ) return;
            announce( `${name} is blocked again.` );
            onEnded();
        }
    } );
}
