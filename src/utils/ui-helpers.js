( function() {
    async function sendMessageWithRetry( message, retries = 3 ) {
        for ( let attempt = 0; ; attempt++ ) {
            try {
                return await chrome.runtime.sendMessage( message );
            } catch ( error ) {
                const canRetry = attempt < retries && error?.message?.includes( 'Could not establish connection' );
                if ( !canRetry ) throw error;
                await new Promise( resolve => setTimeout( resolve, 100 ) );
            }
        }
    }

    window.URLBlockerUI = {
        sendMessageWithRetry
    };

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = {
                sendMessageWithRetry
        };
    }
} )();
