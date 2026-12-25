const { sendMessageWithRetry } = require( '../../src/utils/ui-helpers' );

describe( 'UI Helpers Module', () => {
    describe( 'sendMessageWithRetry', () => {
        it( 'should retry on connection error', async () => {
            chrome.runtime.sendMessage
                .mockRejectedValueOnce( new Error( 'Could not establish connection' ) )
                .mockRejectedValueOnce( new Error( 'Could not establish connection' ) )
                .mockResolvedValueOnce( { success: true } );

            const result = await sendMessageWithRetry( { type: 'test' } );

            expect( result ).toEqual( { success: true } );
            expect( chrome.runtime.sendMessage ).toHaveBeenCalledTimes( 3 );
        } );

        it( 'should throw error after max retries', async () => {
            chrome.runtime.sendMessage.mockRejectedValue(
                new Error( 'Could not establish connection' )
            );

            await expect( sendMessageWithRetry( { type: 'test' } ) ).rejects.toThrow(
                'Could not establish connection'
            );

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledTimes( 4 );
        } );

        it( 'should not retry on other errors', async () => {
            chrome.runtime.sendMessage.mockRejectedValue( new Error( 'Other error' ) );

            await expect( sendMessageWithRetry( { type: 'test' } ) ).rejects.toThrow(
                'Other error'
            );

            expect( chrome.runtime.sendMessage ).toHaveBeenCalledTimes( 1 );
        } );
    } );
} );
