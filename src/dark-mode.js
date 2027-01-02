( function ( root, factory ) {
    const api = factory();

    root.InfinityGauntletDarkMode = api;

    if ( typeof module !== 'undefined' && module.exports ) {
        module.exports = api;
    }
} )( typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const ALWAYS_DARK_MODE_KEY = 'alwaysDarkMode';
    const DARK_MODE_SCHEDULE_KEY = 'darkModeScheduleEnabled';
    const DARK_MODE_START_TIME_KEY = 'darkModeStartTime';
    const DARK_MODE_END_TIME_KEY = 'darkModeEndTime';
    const AUTOMATIC_DARK_MODE_KEYS = [
        ALWAYS_DARK_MODE_KEY,
        DARK_MODE_SCHEDULE_KEY,
        DARK_MODE_START_TIME_KEY,
        DARK_MODE_END_TIME_KEY
    ];
    const SITE_PREFERENCE_PREFIX = 'darkModeSite:';
    const DEFAULT_DARK_MODE_START_TIME = '19:00';
    const DEFAULT_DARK_MODE_END_TIME = '07:00';
    const DARK_MODE_STYLE_ID = 'infinity-gauntlet-dark-mode-style';
    const DARK_MODE_ATTRIBUTE = 'data-infinity-gauntlet-dark-mode';
    const DARK_MODE_CSS = `
html[${DARK_MODE_ATTRIBUTE}="enabled"] {
    background-color: #ffffff !important;
    color-scheme: dark !important;
    filter: invert(1) hue-rotate(180deg) !important;
}

html[${DARK_MODE_ATTRIBUTE}="enabled"] img,
html[${DARK_MODE_ATTRIBUTE}="enabled"] video,
html[${DARK_MODE_ATTRIBUTE}="enabled"] canvas {
    filter: invert(1) hue-rotate(180deg) !important;
}
`;

    function applyInjectedDarkMode( styleId, css, attributeName, enabled ) {
        const rootElement = document.documentElement;
        if ( !rootElement ) return false;

        const existingStyle = document.getElementById( styleId );

        if ( enabled ) {
            let style = existingStyle;

            if ( !style ) {
                style = document.createElement( 'style' );
                style.id = styleId;
                style.dataset.infinityGauntletOwned = 'true';
                ( document.head || rootElement ).appendChild( style );
            }

            if ( style.dataset.infinityGauntletOwned !== 'true' ) {
                throw new Error( 'The page already uses the reserved dark mode style identifier' );
            }

            style.textContent = css;
            rootElement.setAttribute( attributeName, 'enabled' );
            return true;
        }

        if ( existingStyle?.dataset.infinityGauntletOwned === 'true' ) {
            existingStyle.remove();
        }
        rootElement.removeAttribute( attributeName );
        return false;
    }

    function getInjectedDarkModeState( styleId, attributeName ) {
        const style = document.getElementById( styleId );
        return style?.dataset.infinityGauntletOwned === 'true' &&
            document.documentElement?.getAttribute( attributeName ) === 'enabled';
    }

    function applyDarkMode( enabled ) {
        return applyInjectedDarkMode(
            DARK_MODE_STYLE_ID,
            DARK_MODE_CSS,
            DARK_MODE_ATTRIBUTE,
            enabled
        );
    }

    function getDarkModeState() {
        return getInjectedDarkModeState( DARK_MODE_STYLE_ID, DARK_MODE_ATTRIBUTE );
    }

    function parseCssColor( value ) {
        if ( typeof value !== 'string' ) return null;

        const colorFunction = value.match(
            /^color\(\s*(?:srgb|display-p3)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/i
        );
        if ( colorFunction ) {
            const [ , red, green, blue, alpha = '1' ] = colorFunction;
            return parseCssColor(
                `rgba(${Number( red ) * 255}, ${Number( green ) * 255}, ${Number( blue ) * 255}, ${alpha})`
            );
        }

        if ( !value.startsWith( 'rgb' ) ) return null;

        const components = value.match( /[\d.]+/g )?.map( Number );
        if ( !components || components.length < 3 || components.some( Number.isNaN ) ) return null;

        const [ red, green, blue, alpha = 1 ] = components;
        if ( alpha <= 0.05 ) return null;

        return {
            red: ( red * alpha ) + ( 255 * ( 1 - alpha ) ),
            green: ( green * alpha ) + ( 255 * ( 1 - alpha ) ),
            blue: ( blue * alpha ) + ( 255 * ( 1 - alpha ) )
        };
    }

    function getRelativeLuminance( { red, green, blue } ) {
        const channels = [ red, green, blue ].map( value => {
            const channel = value / 255;
            return channel <= 0.04045
                ? channel / 12.92
                : ( ( channel + 0.055 ) / 1.055 ) ** 2.4;
        } );

        return ( 0.2126 * channels[ 0 ] ) +
            ( 0.7152 * channels[ 1 ] ) +
            ( 0.0722 * channels[ 2 ] );
    }

    function getVisibleBackgroundColor() {
        const candidates = [];

        if ( typeof document.elementFromPoint === 'function' ) {
            let element = document.elementFromPoint(
                Math.max( 0, Math.floor( window.innerWidth / 2 ) ),
                Math.max( 0, Math.floor( window.innerHeight / 2 ) )
            );
            const minimumThemeArea = window.innerWidth * window.innerHeight * 0.35;

            while ( element ) {
                const bounds = element.getBoundingClientRect();
                if ( bounds.width * bounds.height >= minimumThemeArea ) {
                    candidates.push( element );
                }
                element = element.parentElement;
            }
        }

        candidates.push( document.body, document.documentElement );

        for ( const element of [ ...new Set( candidates.filter( Boolean ) ) ] ) {
            const color = parseCssColor( window.getComputedStyle( element ).backgroundColor );
            if ( color ) return color;
        }

        return null;
    }

    function isPageAlreadyDark() {
        const backgroundColor = getVisibleBackgroundColor();
        if ( backgroundColor ) return getRelativeLuminance( backgroundColor ) < 0.25;

        const declaredColorScheme = window.getComputedStyle( document.documentElement ).colorScheme;
        if ( declaredColorScheme === 'dark' ) return true;

        const colorSchemeMeta = document.querySelector( 'meta[name="color-scheme"]' );
        return colorSchemeMeta?.content.trim().toLowerCase() === 'dark';
    }

    function normalizeTime( value, fallback ) {
        if ( typeof value !== 'string' || !/^\d{2}:\d{2}$/.test( value ) ) return fallback;

        const [ hours, minutes ] = value.split( ':' ).map( Number );
        if ( hours > 23 || minutes > 59 ) return fallback;
        return value;
    }

    function timeToMinutes( value, fallback ) {
        const normalized = normalizeTime( value, fallback );
        const [ hours, minutes ] = normalized.split( ':' ).map( Number );
        return ( hours * 60 ) + minutes;
    }

    function isTimeWithinSchedule( date, startTime, endTime ) {
        const start = timeToMinutes( startTime, DEFAULT_DARK_MODE_START_TIME );
        const end = timeToMinutes( endTime, DEFAULT_DARK_MODE_END_TIME );
        const current = ( date.getHours() * 60 ) + date.getMinutes();

        if ( start === end ) return true;
        if ( start < end ) return current >= start && current < end;
        return current >= start || current < end;
    }

    function shouldUseAutomaticDarkMode( settings, date = new Date() ) {
        if ( settings?.[ ALWAYS_DARK_MODE_KEY ] === true ) return true;
        if ( settings?.[ DARK_MODE_SCHEDULE_KEY ] !== true ) return false;

        return isTimeWithinSchedule(
            date,
            settings[ DARK_MODE_START_TIME_KEY ],
            settings[ DARK_MODE_END_TIME_KEY ]
        );
    }

    // Each site has its own key, so two devices changing different sites can't overwrite each other.
    function getSitePreferenceKey( url ) {
        const { host, protocol } = new URL( url );
        return `${SITE_PREFERENCE_PREFIX}${host.replace( /^www\./, '' ) || protocol}`;
    }

    function normalizeSitePreference( value ) {
        return [ 'on', 'off' ].includes( value ) ? value : 'auto';
    }

    function shouldUseDarkMode( settings, sitePreference, date = new Date() ) {
        const preference = normalizeSitePreference( sitePreference );
        return preference === 'auto' ? shouldUseAutomaticDarkMode( settings, date ) : preference === 'on';
    }

    // A schedule that starts when it ends is dark all day, so it is saved as Dark instead. Null when nothing changes.
    function getScheduleConversion( settings ) {
        if ( settings?.[ ALWAYS_DARK_MODE_KEY ] === true || settings?.[ DARK_MODE_SCHEDULE_KEY ] !== true ) return null;
        const start = timeToMinutes( settings[ DARK_MODE_START_TIME_KEY ], DEFAULT_DARK_MODE_START_TIME );
        const end = timeToMinutes( settings[ DARK_MODE_END_TIME_KEY ], DEFAULT_DARK_MODE_END_TIME );
        return start === end ? { [ ALWAYS_DARK_MODE_KEY ]: true, [ DARK_MODE_SCHEDULE_KEY ]: false } : null;
    }

    function getNextScheduleBoundaryDelay( settings, date = new Date() ) {
        if ( settings?.[ ALWAYS_DARK_MODE_KEY ] === true ||
            settings?.[ DARK_MODE_SCHEDULE_KEY ] !== true ) {
            return null;
        }

        const start = timeToMinutes(
            settings[ DARK_MODE_START_TIME_KEY ],
            DEFAULT_DARK_MODE_START_TIME
        );
        const end = timeToMinutes(
            settings[ DARK_MODE_END_TIME_KEY ],
            DEFAULT_DARK_MODE_END_TIME
        );
        if ( start === end ) return null;

        const candidates = [];
        for ( let dayOffset = 0; dayOffset <= 1; dayOffset++ ) {
            for ( const minutes of [ start, end ] ) {
                const candidate = new Date( date );
                candidate.setDate( date.getDate() + dayOffset );
                candidate.setHours( Math.floor( minutes / 60 ), minutes % 60, 0, 0 );
                if ( candidate > date ) candidates.push( candidate );
            }
        }

        if ( candidates.length === 0 ) return null;
        const nextBoundary = Math.min( ...candidates.map( candidate => candidate.getTime() ) );
        return Math.max( 1000, nextBoundary - date.getTime() );
    }

    return {
        ALWAYS_DARK_MODE_KEY,
        DARK_MODE_SCHEDULE_KEY,
        DARK_MODE_START_TIME_KEY,
        DARK_MODE_END_TIME_KEY,
        AUTOMATIC_DARK_MODE_KEYS,
        SITE_PREFERENCE_PREFIX,
        DEFAULT_DARK_MODE_START_TIME,
        DEFAULT_DARK_MODE_END_TIME,
        DARK_MODE_STYLE_ID,
        DARK_MODE_ATTRIBUTE,
        DARK_MODE_CSS,
        applyInjectedDarkMode,
        getInjectedDarkModeState,
        applyDarkMode,
        getDarkModeState,
        parseCssColor,
        getRelativeLuminance,
        getVisibleBackgroundColor,
        isPageAlreadyDark,
        normalizeTime,
        timeToMinutes,
        isTimeWithinSchedule,
        shouldUseAutomaticDarkMode,
        getSitePreferenceKey,
        normalizeSitePreference,
        shouldUseDarkMode,
        getScheduleConversion,
        getNextScheduleBoundaryDelay
    };
} );
