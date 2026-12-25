import { startVisibleWait } from './visible-wait.js';

// Changes that count down before they happen. They live as long as the main page itself, so moving between
// its pages keeps them going, while closing or reloading it drops them and leaves everything as it was.
const changes = new Map();
const listeners = new Set();

function notify() {
    for ( const listener of [ ...listeners ] ) listener();
}

export function getSlowChange( id ) {
    return changes.get( id );
}

export function getSlowChangeIds() {
    return [ ...changes.keys() ];
}

export function cancelSlowChange( id ) {
    const change = changes.get( id );
    if ( !change ) return;
    change.controller.abort();
    changes.delete( id );
    notify();
}

// `apply` runs when the countdown ends and reports its own failures. Asking for the same change again
// keeps the countdown, and asking for a different value starts over.
export function startSlowChange( id, { seconds, value, apply } ) {
    const previous = changes.get( id );
    if ( previous && previous.value === value ) return;
    previous?.controller.abort();

    const change = { value, remaining: seconds, controller: new AbortController() };
    changes.set( id, change );
    startVisibleWait( {
        seconds,
        signal: change.controller.signal,
        onSecond( remaining ) {
            change.remaining = remaining;
            notify();
        },
        async onEnd() {
            change.remaining = 0;
            await apply();
            if ( changes.get( id ) !== change ) return;
            changes.delete( id );
            notify();
        }
    } );
}

export function watchSlowChanges( onChange, signal ) {
    listeners.add( onChange );
    signal.addEventListener( 'abort', () => listeners.delete( onChange ), { once: true } );
}
