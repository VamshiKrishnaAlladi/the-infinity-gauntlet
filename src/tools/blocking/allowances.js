import '../../utils/site-rules.js';
import { createButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { formatClock, startCountdown } from '../../utils/countdown.js';
import { requestFromWorker } from '../worker-request.js';

const { toSiteEntry } = globalThis.InfinityGauntletSiteRules;

export const ALLOWANCES_KEY = 'allowedUntil';

export async function getAllowances() {
    return ( await requestFromWorker( { type: 'getAllowances' } ) ).allowances;
}

export function getAllowedSite( { hostname } ) {
    return toSiteEntry( `https://${hostname}/` );
}

async function endAllowances( allowances ) {
    for ( const { hostname } of allowances ) {
        await requestFromWorker( { type: 'endBypass', url: `https://${hostname}/` } );
    }
}

export function createClock( allowance, { signal, onEnded } ) {
    const clock = createElement( 'b', { className: 'num' } );
    startCountdown( {
        expiresAt: allowance.expiresAt,
        signal,
        onSecond: remaining => { clock.textContent = formatClock( remaining ); },
        onEnd: () => endAllowances( [ allowance ] ).catch( () => { } ).then( onEnded )
    } );
    return clock;
}

export function createEndButton( name, allowances, { problem, announce, onEnded } ) {
    return createButton( {
        label: 'End now',
        ariaLabel: `End access to ${name} now`,
        async onClick() {
            const isEnded = await problem.guard( () => endAllowances( allowances ), 'Couldn\u2019t end it.' );
            if ( !isEnded ) return;
            announce( `${name} is blocked again.` );
            onEnded();
        }
    } );
}
