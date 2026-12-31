require( '../src/utils/ui-helpers' );

global.chrome = {
    storage: {
        sync: {
            get: jest.fn(),
            set: jest.fn(),
            remove: jest.fn()
        },
        session: {
            get: jest.fn(),
            set: jest.fn(),
            remove: jest.fn()
        },
        local: {
            get: jest.fn(),
            set: jest.fn(),
            remove: jest.fn()
        },
        onChanged: {
            addListener: jest.fn(),
            removeListener: jest.fn()
        }
    },
    runtime: {
        sendMessage: jest.fn(),
        getURL: jest.fn( path => `chrome-extension://test/${path}` ),
        getContexts: jest.fn(),
        onMessage: {
            addListener: jest.fn()
        },
        onStartup: {
            addListener: jest.fn()
        },
        lastError: null
    },
    windows: {
        get: jest.fn(),
        getAll: jest.fn(),
        update: jest.fn(),
        onBoundsChanged: {
            addListener: jest.fn()
        },
        onFocusChanged: {
            addListener: jest.fn()
        }
    },
    commands: {
        onCommand: {
            addListener: jest.fn()
        }
    },
    alarms: {
        create: jest.fn(),
        clear: jest.fn(),
        onAlarm: {
            addListener: jest.fn()
        }
    },
    webNavigation: {
        getAllFrames: jest.fn(),
        onBeforeNavigate: {
            addListener: jest.fn()
        },
        onCommitted: {
            addListener: jest.fn()
        },
        onHistoryStateUpdated: {
            addListener: jest.fn()
        },
        onReferenceFragmentUpdated: {
            addListener: jest.fn()
        }
    },
    tabs: {
        update: jest.fn(),
        remove: jest.fn(),
        goBack: jest.fn(),
        getCurrent: jest.fn(),
        query: jest.fn(),
        get: jest.fn(),
        create: jest.fn(),
        captureVisibleTab: jest.fn(),
        onActivated: {
            addListener: jest.fn(),
            removeListener: jest.fn()
        },
        onRemoved: {
            addListener: jest.fn()
        },
        onUpdated: {
            addListener: jest.fn()
        }
    },
    scripting: {
        executeScript: jest.fn()
    },
    extension: {
        isAllowedFileSchemeAccess: jest.fn()
    },
    downloads: {
        download: jest.fn()
    },
    offscreen: {
        createDocument: jest.fn()
    },
    action: {
        setBadgeText: jest.fn(),
        setBadgeBackgroundColor: jest.fn()
    }
};

beforeEach( () => {
    jest.clearAllMocks();
} );
