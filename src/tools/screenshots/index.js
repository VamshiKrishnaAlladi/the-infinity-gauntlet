import '../../screenshot-store.js';
import '../../utils/ui-helpers.js';
import { createButton, createOpenLink, createSplitButton } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import { requestFromWorker } from '../worker-request.js';
import { mountLibrary } from './library.js';
import { mountOptions } from './options.js';
import { CAPTURE_MODES, readScreenshotSettings } from './settings.js';
import { describeStatus } from './usage.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const { sendMessageWithRetry } = window.URLBlockerUI;
const CAPTURE_STATUS_KEY = 'captureStatus';
const FAILURE_TEXT = {
    'tab-switched': 'Stopped: tab changed',
    'tab-closed': 'Stopped: tab closed',
    lost: 'Stopped by the browser',
    'too-large': 'Page is too large',
    'page-changed': 'Stopped: page changed',
    'not-saved': 'Not saved to library',
    'not-allowed': 'Can\u2019t capture this',
    failed: 'Capture failed'
};

export function describeLibrary( count ) {
    return count === 0 ? 'No screenshots yet' : `${count} in library`;
}

async function getCaptureStatus() {
    const stored = await chrome.storage.session.get( [ CAPTURE_STATUS_KEY ] );
    return stored[ CAPTURE_STATUS_KEY ] || null;
}

function isAboutThisPage( captureStatus, context ) {
    return captureStatus.tabId === context.tabId && captureStatus.url === context.url;
}

function showCaptureButton( view, { libraryStatus, captureMode, startCapture } ) {
    view.render( {
        status: libraryStatus,
        control: createSplitButton( {
            label: 'Capture',
            onClick: () => startCapture( captureMode ),
            menuLabel: 'More ways to capture',
            items: CAPTURE_MODES.map( ( { value, label, hint } ) => ( { label, hint, onSelect: () => startCapture( value ) } ) )
        } ),
        progress: null
    } );
}

function getRunningText( { phase, position, total }, isThisTab ) {
    if ( phase === 'cancelling' ) return 'Cancelling\u2026';
    if ( !isThisTab ) return 'Capturing another tab';
    if ( phase === 'starting' ) return 'Starting, stay on this tab';
    if ( phase === 'saving' ) return 'Saving\u2026';
    return [
        createElement( 'span', { className: 'num', children: [ `${position} of ${total}` ] } ),
        ', stay on this tab'
    ];
}

function showFailure( view, captureStatus, startCapture ) {
    const { mode, reason, message, fallbackDownloadId } = captureStatus;
    const download = () => view.run( async () => {
        await requestFromWorker( { type: 'downloadCapturedScreenshotFallback', fallbackDownloadId } );
        view.announce( 'Screenshot downloaded.' );
    }, 'Couldn\u2019t download it' );

    view.render( {
        error: { text: FAILURE_TEXT[ reason ] || FAILURE_TEXT.failed, detail: message },
        control: fallbackDownloadId
            ? createButton( { label: 'Download', ariaLabel: 'Download the screenshot', onClick: download } )
            : createButton( { label: 'Try again', onClick: () => startCapture( mode ) } ),
        progress: null
    } );
}

async function mountPopupRow( view, context ) {
    const libraryStatus = describeLibrary( await screenshotStore.countScreenshotLibraryItems() );
    if ( context.kind === 'browser' || context.kind === 'blocked' ) {
        view.render( { status: libraryStatus, control: createOpenLink( screenshots ), progress: null } );
        return;
    }

    const { captureMode } = await readScreenshotSettings();
    let cancelButton = null;

    // The outcome arrives as a stored status, so the row is the same if the popup is closed and opened again.
    const startCapture = mode => view.run( async () => {
        await sendMessageWithRetry( { type: 'captureScreenshot', mode } );
    }, FAILURE_TEXT.failed );

    function showRunning( captureStatus ) {
        const { phase, position, total } = captureStatus;
        const changes = {
            status: getRunningText( captureStatus, captureStatus.tabId === context.tabId ),
            progress: phase === 'capturing' ? { label: 'Capture', value: position, max: total } : null
        };
        if ( !cancelButton ) {
            cancelButton = createButton( {
                label: 'Cancel',
                ariaLabel: 'Cancel the capture',
                onClick: () => requestFromWorker( { type: 'cancelCapture' } )
                    .catch( error => console.error( 'Popup: Error cancelling capture:', error ) )
            } );
            changes.control = cancelButton;
        }
        view.render( changes );
        cancelButton.disabled = phase === 'cancelling';
    }

    function show( captureStatus ) {
        if ( captureStatus?.state === 'running' ) {
            showRunning( captureStatus );
            return;
        }
        cancelButton = null;
        if ( captureStatus && isAboutThisPage( captureStatus, context ) ) {
            showFailure( view, captureStatus, startCapture );
        } else {
            showCaptureButton( view, { libraryStatus, captureMode, startCapture } );
        }
    }

    function handleStorageChange( changes, areaName ) {
        if ( areaName === 'session' && changes[ CAPTURE_STATUS_KEY ] ) show( changes[ CAPTURE_STATUS_KEY ].newValue );
    }

    chrome.storage.onChanged.addListener( handleStorageChange );
    view.signal.addEventListener( 'abort', () => {
        chrome.storage.onChanged.removeListener( handleStorageChange );
    }, { once: true } );
    show( await getCaptureStatus() );
}

export const screenshots = {
    id: 'screenshots',
    name: 'Screenshots',
    stone: 'turquoise',
    shapes: '<path class="faint" d="M8.500 4.500h7L17.300 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2.700z"/><circle class="solid" cx="12" cy="13" r="3" stroke="none"/>',
    page: 'src/main.html#/screenshots',
    description: 'Capture pages, hide private details and keep them on this computer.',
    isAvailable: () => true,
    mountPopupRow,
    describeStatus,
    isWide: true,
    tabs: [
        { id: 'library', name: 'Library', mountPage: mountLibrary },
        { id: 'options', name: 'Options', mountPage: mountOptions }
    ]
};
