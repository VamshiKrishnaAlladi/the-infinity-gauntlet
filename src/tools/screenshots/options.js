import '../../screenshot-store.js';
import '../../utils/time-format.js';
import { createChoice } from '../../ui/controls.js';
import { createElement } from '../../ui/elements.js';
import {
    createChoiceRow, createProblemLine, createRefresher, createSection, createSettingRow, createSwitch
} from '../../ui/page-parts.js';
import { watchStorage } from '../../utils/settings-store.js';
import {
    CAPTURE_MODES, REDACTION_NOTE, REDACTION_STYLES, isScreenshotSettingKey, readScreenshotSettings, saveCaptureMode,
    saveIncludeCaptureTime, saveRedactionStyle
} from './settings.js';

const screenshotStore = globalThis.InfinityGauntletScreenshotStore;
const { getScreenshotFilename } = globalThis.InfinityGauntletTimeFormat;
const EXAMPLE_TITLE = 'How gauntlets were made';
const EXAMPLE_DATE = new Date( 2026, 11, 24, 18, 42, 10 );
const SAVE_FAILED = 'Couldn\u2019t save it.';

// The details describe the option in force, followed by the setting's own note.
function createOptionRow( { title, note, options, problem, save } ) {
    const details = createElement( 'span', { className: 'choice-details' } );
    const control = createElement( 'div' );
    const describe = value => {
        const { hint } = options.find( option => option.value === value );
        details.textContent = note ? `${hint}. ${note}` : hint;
        details.title = details.textContent;
    };

    async function select( value ) {
        const isSaved = await problem.guard( () => save( value ), SAVE_FAILED );
        if ( isSaved ) describe( value );
        return isSaved;
    }

    return {
        row: createChoiceRow( { title, details: [ details ], control } ),
        show( selected ) {
            describe( selected );
            // Drawing it again would take the focus away from the person using it.
            if ( control.contains( document.activeElement ) ) return;
            control.replaceChildren( createChoice( { label: title, options, selected, onSelect: select, variant: 'filled' } ) );
        }
    };
}

function createNewScreenshotsSection() {
    const problem = createProblemLine();
    const captureMode = createOptionRow( {
        title: 'Capture button takes', options: CAPTURE_MODES, problem, save: saveCaptureMode
    } );
    const redactionStyle = createOptionRow( {
        title: 'Redaction style', note: REDACTION_NOTE, options: REDACTION_STYLES, problem, save: saveRedactionStyle
    } );
    const element = createSection( {
        title: 'New screenshots',
        children: [
            createElement( 'div', { className: 'box rows', children: [ captureMode.row, redactionStyle.row ] } ),
            problem.element
        ]
    } );
    return {
        element,
        show( settings ) {
            captureMode.show( settings.captureMode );
            redactionStyle.show( settings.redactionStyle );
        }
    };
}

function createExportSection() {
    const title = 'Add the capture time to the file name';
    const problem = createProblemLine();
    const example = createElement( 'span' );
    const showExample = includeTimestamp => {
        example.textContent = getScreenshotFilename( EXAMPLE_TITLE, { date: EXAMPLE_DATE, includeTimestamp } );
    };
    const control = createSwitch( {
        label: title,
        checked: true,
        async onChange( isIncluded ) {
            const isSaved = await problem.guard( () => saveIncludeCaptureTime( isIncluded ), SAVE_FAILED );
            if ( isSaved ) showExample( isIncluded );
            return isSaved;
        }
    } );
    const row = createSettingRow( { title, description: example, control } );
    const element = createSection( {
        title: 'Exported files',
        description: 'Used by both the editor and the library.',
        children: [ createElement( 'div', { className: 'box rows', children: [ row ] } ), problem.element ]
    } );
    return {
        element,
        show( { isTimeIncluded } ) {
            control.checked = isTimeIncluded;
            showExample( isTimeIncluded );
        }
    };
}

export async function mountOptions( container, { signal } ) {
    const sections = [ createNewScreenshotsSection(), createExportSection() ];

    async function load() {
        const settings = {
            ...await readScreenshotSettings(),
            isTimeIncluded: await screenshotStore.shouldIncludeCaptureTime()
        };
        if ( signal.aborted ) return;
        for ( const section of sections ) section.show( settings );
    }

    await load();
    // For a change made in the editor, in another tab or on another computer.
    const refresh = createRefresher( () => load()
        .catch( error => console.error( 'Main page: Error reading the screenshot settings:', error ) ) );
    watchStorage( {
        areas: [ 'sync', 'local' ],
        isRelevant: isScreenshotSettingKey,
        onChange: refresh,
        signal
    } );
    container.append( ...sections.map( section => section.element ) );
}
