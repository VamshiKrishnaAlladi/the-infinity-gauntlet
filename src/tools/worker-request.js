import '../utils/ui-helpers.js';

const { sendMessageWithRetry } = window.URLBlockerUI;

export async function requestFromWorker( message ) {
    const response = await sendMessageWithRetry( message );
    if ( !response?.success ) throw new Error( response?.error || 'The extension did not answer' );
    return response;
}
