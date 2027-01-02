import '../../utils/site-rules.js';
import '../../utils/earned-time.js';
import { createButton } from '../../ui/controls.js';
import { askInDialog, askToDelete } from '../../ui/dialog.js';
import { createElement, createIcon } from '../../ui/elements.js';
import {
    createEmptyRow, createProblemLine, createRefresher, createRow, createSection, replaceRows
} from '../../ui/page-parts.js';
import { readSettings, saveSettings } from '../../utils/settings-store.js';
import { cancelSlowChange, getSlowChange, getSlowChangeIds, startSlowChange, watchSlowChanges } from '../../utils/slow-changes.js';
import { requestFromWorker } from '../worker-request.js';
import { createChoicePrompt } from './choice-prompt.js';
import { getEntryTitle, toEntry } from './entries.js';
import { WEAKENING_SECONDS } from './weakening.js';

const earnedTime = globalThis.InfinityGauntletEarnedTime;
const { LABELS, GROUPS_KEY, BLOCK_LIST_KEY, LIMITS } = earnedTime;
const EDIT_PREFIX = 'group-edit:';
const DELETE_PREFIX = 'group-delete:';
const SAVED_SHOWN_MS = 2000;
const NAME_MAX = 30;
const CAP_UNITS = [ { value: 'min', minutes: 1, step: 5 }, { value: 'h', minutes: 60, step: 0.5 } ];

export const EARNED_TIME_KEYS = [ GROUPS_KEY, earnedTime.BALANCES_KEY ];

function describeGroup( group ) {
    return [
        `${group.earnSites.length} ${LABELS.earn}`,
        `${group.spendSites.length} ${LABELS.spend}`,
        `1 : ${earnedTime.formatRateFactor( group )}`,
        `Holds ${earnedTime.formatMinutes( group.capMinutes )}`
    ].join( ' \u00b7 ' );
}

function createGroupId() {
    return `group-${Date.now().toString( 36 )}-${Math.random().toString( 36 ).slice( 2, 8 )}`;
}

async function readGroups() {
    return earnedTime.readGroups( await readSettings( { [ GROUPS_KEY ]: undefined, [ BLOCK_LIST_KEY ]: [] } ) );
}

async function readBlockList() {
    return ( await readSettings( { [ BLOCK_LIST_KEY ]: [] } ) )[ BLOCK_LIST_KEY ];
}

function describeBlockListClashes( group, blockedUrls ) {
    return earnedTime.findBlockListClashes( group, blockedUrls ).map( ( { role, entry } ) => ( {
        role, entry, text: `${entry} is on the block list, so it is hard-blocked.`
    } ) );
}

function saveGroups( groups ) {
    return saveSettings( { [ GROUPS_KEY ]: groups } );
}

// Settings can't save a group with no name and no sites, so one in storage is left over from a new group that was
// never filled in. Only those are taken out; every other group stays exactly as it was saved.
async function dropUnfinishedGroups() {
    const saved = ( await readSettings( { [ GROUPS_KEY ]: undefined } ) )[ GROUPS_KEY ];
    if ( !Array.isArray( saved ) || !saved.some( earnedTime.isUnfinishedGroup ) ) return;
    await saveGroups( saved.filter( group => !earnedTime.isUnfinishedGroup( group ) ) );
}

// ---------- the editor ----------

function createRowProblem( id ) {
    const element = createElement( 'p', { className: 'error', attributes: { id, role: 'alert' } } );
    element.hidden = true;
    return {
        element,
        show( text ) {
            element.replaceChildren( createIcon( 'alert' ), createElement( 'span', { children: [ text ] } ) );
            element.hidden = false;
        },
        clear() {
            element.hidden = true;
            element.replaceChildren();
        }
    };
}

// One field per site, so a mistake can be shown on its own row.
function createSiteList( { role, label, singular, placeholder } ) {
    const rows = createElement( 'div', { className: 'site-rows' } );
    const add = createButton( {
        ariaLabel: `Add ${singular}`, children: [ createIcon( 'plus' ), 'Add site' ], onClick: () => addRow( '' ).input.focus()
    } );
    add.classList.add( 'add-site' );
    const element = createElement( 'fieldset', { className: `site-list ${role}`, children: [
        createElement( 'legend', { className: 'role-tag', children: [ label ] } ), rows, add
    ] } );
    const entries = new Map();
    let count = 0;

    function addRow( value ) {
        count += 1;
        const problem = createRowProblem( `${role}-site-problem-${count}` );
        const input = createElement( 'input', {
            className: 'field',
            attributes: {
                type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder,
                'aria-label': singular, 'aria-describedby': problem.element.id
            }
        } );
        input.value = value;
        const remove = createButton( { children: [ createIcon( 'trash' ) ], onClick: () => removeRow( row ) } );
        remove.classList.add( 'quiet', 'icon-only' );
        const nameRemove = () => remove.setAttribute( 'aria-label', `Remove ${input.value.trim() || singular}` );
        input.addEventListener( 'input', nameRemove );
        nameRemove();
        const row = createElement( 'div', { className: 'site-row', children: [ input, remove, problem.element ] } );
        entries.set( row, { input, problem } );
        rows.append( row );
        return { input };
    }

    function removeRow( row ) {
        const next = row.nextElementSibling || row.previousElementSibling;
        row.remove();
        entries.delete( row );
        ( next ? entries.get( next ).input : addRow( '' ).input ).focus();
    }

    function set( sites ) {
        rows.replaceChildren();
        entries.clear();
        for ( const site of sites.length > 0 ? sites : [ '' ] ) addRow( site );
    }

    // The sites to save, or the row that isn't an address. Empty rows are skipped.
    function read() {
        const sites = [];
        for ( const { input } of entries.values() ) {
            const text = input.value.trim();
            if ( !text ) continue;
            const entry = toEntry( text, 'section' );
            if ( !entry ) return { input, text: `\u201c${text}\u201d isn\u2019t an address.` };
            if ( !sites.some( existing => existing.toLowerCase() === entry.toLowerCase() ) ) sites.push( entry );
        }
        return { sites };
    }

    function findInput( entry ) {
        return [ ...entries.values() ].find( ( { input } ) => toEntry( input.value.trim(), 'section' ) === entry )?.input || null;
    }

    function showProblem( input, text ) {
        for ( const { input: other, problem } of entries.values() ) {
            if ( other === input ) problem.show( text );
            else problem.clear();
        }
    }

    function clearProblems() {
        for ( const { problem } of entries.values() ) problem.clear();
    }

    function readAll() {
        return [ ...entries.values() ].map( ( { input } ) => input.value.trim() ).filter( Boolean );
    }

    // The sites as they would be saved, in a fixed order, to tell whether the list really changed.
    function readSorted() {
        const sites = [];
        for ( const text of readAll() ) {
            const entry = toEntry( text, 'section' ) || text;
            if ( !sites.some( existing => existing.toLowerCase() === entry.toLowerCase() ) ) sites.push( entry );
        }
        return sites.sort();
    }

    return {
        element, set, read, readAll, readSorted, findInput, showProblem, clearProblems,
        has: input => element.contains( input ),
        firstInput: () => entries.values().next().value?.input || null
    };
}

// Clicking the pill turns only its number into a field, in place. Enter or leaving it takes the number and puts the
// label back; a number out of range keeps the rate as it was and says why.
function createRateField( { onChange, onInvalid } ) {
    const [ lowest, highest ] = earnedTime.RATE_FACTOR_LIMITS;
    const hint = createElement( 'span', { attributes: { id: 'group-rate-hint' }, children: [ 'Minutes to spend per minute earned' ] } );
    hint.hidden = true;
    const value = createElement( 'button', {
        className: 'rate-value num',
        attributes: { type: 'button', 'aria-label': 'Change rate', 'aria-describedby': 'group-rate-hint' }
    } );
    const input = createElement( 'input', {
        className: 'rate-input num',
        attributes: {
            id: 'group-rate', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false',
            'aria-label': 'Minutes to spend per minute earned', 'aria-describedby': 'group-problem'
        }
    } );
    const pill = createElement( 'span', { className: 'rate-pill num', children: [ '1 : ', value ] } );
    const element = createElement( 'div', { className: 'flow-rate', attributes: { role: 'group', 'aria-label': 'Rate' }, children: [
        createElement( 'span', { className: 'flow-arrow', attributes: { 'aria-hidden': 'true' }, children: [ '\u2192' ] } ),
        pill, hint
    ] } );
    let current = null;
    // Taking the field out blurs it, which would take it out again.
    let isLeaving = false;

    function edit() {
        if ( input.isConnected ) return;
        input.value = value.textContent;
        value.replaceWith( input );
        input.focus();
        input.select();
    }

    function showLabel() {
        if ( !input.isConnected || isLeaving ) return;
        const hadFocus = document.activeElement === input;
        isLeaving = true;
        input.replaceWith( value );
        isLeaving = false;
        if ( hadFocus ) value.focus();
    }

    function commit() {
        if ( !input.isConnected || isLeaving ) return;
        const text = input.value.trim();
        if ( text !== value.textContent ) {
            const rate = earnedTime.parseRateFactor( text );
            if ( rate ) {
                current = rate;
                value.textContent = earnedTime.formatRateFactor( rate );
                onChange();
            } else {
                onInvalid( value, `Enter a number from ${lowest} to ${highest}, such as 0.5. The rate stays 1 : ${value.textContent}.` );
            }
        }
        showLabel();
    }

    pill.addEventListener( 'click', edit );
    input.addEventListener( 'keydown', event => {
        if ( event.key === 'Enter' ) {
            event.preventDefault();
            commit();
        } else if ( event.key === 'Escape' ) {
            event.preventDefault();
            showLabel();
        }
    } );
    input.addEventListener( 'blur', commit );
    // The field's own typing isn't a change until it is taken.
    input.addEventListener( 'input', event => event.stopPropagation() );

    function set( group ) {
        current = { earnMinutes: group.earnMinutes, spendMinutes: group.spendMinutes };
        value.textContent = earnedTime.formatRateFactor( current );
        showLabel();
    }

    // A rate that wasn't changed keeps its exact minutes, so a group saved with another ratio stays as it is.
    function read() {
        commit();
        return { rate: current };
    }

    return { element, set, read, peek: () => value.textContent };
}

// − and + step a number field to the next multiple of the step, within its range; the field can still be typed in.
// `getStep` gives { size, unit, lowest, highest }, which can change with the cap's unit. `after` joins the same capsule.
function createStepper( input, getStep, after = [] ) {
    const less = createButton( { variant: 'quiet', children: [ '\u2212' ], onClick: () => step( -1 ) } );
    const more = createButton( { variant: 'quiet', children: [ '+' ], onClick: () => step( 1 ) } );
    for ( const button of [ less, more ] ) button.classList.add( 'step' );
    const element = createElement( 'span', { className: 'stepper', children: [ less, input, more, ...after ] } );

    function step( direction ) {
        const { size, lowest, highest } = getStep();
        const value = Number( input.value );
        const start = input.value.trim() && Number.isFinite( value ) ? value : lowest;
        const next = direction > 0 ? Math.floor( start / size + 1e-9 ) * size + size : Math.ceil( start / size - 1e-9 ) * size - size;
        input.value = String( Number( Math.min( highest, Math.max( lowest, next ) ).toFixed( 2 ) ) );
        input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
    }

    function update() {
        const { size, unit, lowest, highest } = getStep();
        const value = Number( input.value );
        const isNumber = Boolean( input.value.trim() ) && Number.isFinite( value );
        less.disabled = isNumber && value <= lowest;
        more.disabled = isNumber && value >= highest;
        less.setAttribute( 'aria-label', `${size} ${unit} less` );
        more.setAttribute( 'aria-label', `${size} ${unit} more` );
    }

    input.addEventListener( 'input', update );
    return { element, update };
}

// The cap is kept in minutes and entered in minutes or hours. A cap of whole hours shows in hours; any other shows
// in minutes. The amount it comes to always shows beside it, since stepping makes the number itself less clear.
function createLimitFields() {
    const [ lowestDays, highestDays ] = LIMITS.expiryDays;
    const [ lowestCap, highestCap ] = LIMITS.capMinutes;
    const expiry = createElement( 'input', {
        className: 'field',
        attributes: {
            id: 'group-expiryDays', type: 'number', min: String( lowestDays ), max: String( highestDays ), step: '1',
            inputmode: 'numeric', 'aria-describedby': 'group-problem'
        }
    } );
    const cap = createElement( 'input', {
        className: 'field',
        attributes: {
            id: 'group-capAmount', type: 'number', min: '0', step: 'any', inputmode: 'decimal',
            'aria-describedby': 'group-cap-total group-problem'
        }
    } );
    const unit = createElement( 'select', {
        className: 'field',
        attributes: { id: 'group-capUnit', 'aria-label': 'Unit of the balance cap' },
        children: CAP_UNITS.map( ( { value } ) => createElement( 'option', { attributes: { value }, children: [ value ] } ) )
    } );
    const total = createElement( 'span', { attributes: { id: 'group-cap-total' } } );
    const expirySteps = createStepper( expiry, () => ( { size: 1, unit: 'day', lowest: lowestDays, highest: highestDays } ) );
    const capSteps = createStepper( cap, () => {
        const { minutes, step } = CAP_UNITS.find( ( { value } ) => value === unit.value );
        return { size: step, unit: unit.value, lowest: Math.max( lowestCap / minutes, step === 0.5 ? 0.5 : lowestCap ), highest: highestCap / minutes };
    }, [ createElement( 'span', { className: 'stepper-line', attributes: { 'aria-hidden': 'true' } } ), unit ] );
    const label = ( input, text ) => createElement( 'label', { attributes: { for: input.id }, children: [ text ] } );
    const element = createElement( 'fieldset', { className: 'group-limits', children: [
        createElement( 'legend', { className: 'role-tag', children: [ 'Limits' ] } ),
        createElement( 'div', { className: 'limit-line', children: [ label( expiry, 'Expires after' ), expirySteps.element, 'days' ] } ),
        createElement( 'div', { className: 'limit-line', children: [ label( cap, 'Holds at most' ), capSteps.element, total ] } )
    ] } );

    // Whole minutes, or null.
    function readCap() {
        const amount = Number( cap.value );
        if ( !cap.value.trim() || !Number.isFinite( amount ) ) return null;
        const minutes = amount * CAP_UNITS.find( ( { value } ) => value === unit.value ).minutes;
        const whole = Math.round( minutes );
        return Math.abs( minutes - whole ) < 1e-9 ? whole : null;
    }

    function showTotal() {
        const minutes = readCap();
        total.textContent = minutes > 0 ? `\u2192 ${earnedTime.formatMinutes( minutes )}` : '';
        capSteps.update();
    }

    function set( { expiryDays, capMinutes } ) {
        expiry.value = String( expiryDays );
        const isHours = capMinutes > 0 && capMinutes % 60 === 0;
        cap.value = String( isHours ? capMinutes / 60 : capMinutes );
        unit.value = isHours ? 'h' : 'min';
        expirySteps.update();
        showTotal();
    }

    function read() {
        const expiryDays = Number( expiry.value );
        if ( !Number.isInteger( expiryDays ) || expiryDays < lowestDays || expiryDays > highestDays ) {
            return { input: expiry, text: `Enter whole days from ${lowestDays} to ${highestDays}.` };
        }
        const capMinutes = readCap();
        if ( capMinutes === null || capMinutes < lowestCap || capMinutes > highestCap ) {
            const range = `${earnedTime.formatMinutes( lowestCap )} to ${earnedTime.formatMinutes( highestCap )}`;
            return { input: cap, text: `Enter a cap from ${range}, in whole minutes.` };
        }
        return { values: { expiryDays, capMinutes } };
    }

    // What the fields hold, even while they aren't valid.
    function readLoose() {
        return { expiryDays: Number( expiry.value ) || 0, capMinutes: readCap() || 0 };
    }

    cap.addEventListener( 'input', showTotal );
    unit.addEventListener( 'input', showTotal );
    return { element, set, read, readLoose };
}

function formatWait( seconds ) {
    return earnedTime.formatBalance( seconds * 1000 );
}

// Changes stay in the form until Save. A new group is saved only once it has a name, an Earn site and a Spend site.
function createEditor( { onSave, onOpen, onClose, getWaitSeconds } ) {
    const problem = createProblemLine( 'group-problem' );
    const prompt = createChoicePrompt( 'Sites on the block list' );
    const name = createElement( 'input', {
        className: 'field group-name',
        attributes: {
            id: 'group-name', autocomplete: 'off', maxlength: String( NAME_MAX ), placeholder: 'Group name',
            'aria-label': 'Group name', 'aria-describedby': 'group-name-count'
        }
    } );
    const nameCount = createElement( 'span', { className: 'name-count small muted', attributes: { id: 'group-name-count' } } );
    const close = createButton( { ariaLabel: 'Close', variant: 'quiet icon-only', children: [ createIcon( 'close' ) ], onClick: () => closeEditor() } );
    close.title = 'Close';
    const siteLists = {
        earn: createSiteList( { role: 'earn', label: LABELS.earnSites, singular: LABELS.earnSite, placeholder: 'linkedin.com/learning' } ),
        spend: createSiteList( { role: 'spend', label: LABELS.spendSites, singular: LABELS.spendSite, placeholder: 'youtube.com' } )
    };
    const rate = createRateField( {
        onChange: () => noteChange(),
        onInvalid: ( target, text ) => {
            problem.show( text );
            markInvalid( target );
        }
    } );
    const limits = createLimitFields();
    const status = createElement( 'span', { className: 'save-status small muted', attributes: { role: 'status' } } );
    const submit = createElement( 'button', { className: 'btn primary', attributes: { type: 'submit' }, children: [ 'Save' ] } );
    const form = createElement( 'form', {
        className: 'editor',
        attributes: { novalidate: '', 'aria-label': 'Group' },
        children: [
            createElement( 'div', { className: 'editor-top', children: [
                createElement( 'div', { className: 'name-field', children: [ name, nameCount ] } ), close
            ] } ),
            createElement( 'div', { className: 'group-flow', children: [ siteLists.earn.element, rate.element, siteLists.spend.element ] } ),
            limits.element,
            problem.element,
            prompt.element,
            createElement( 'div', { className: 'editor-foot', children: [ status, submit ] } )
        ]
    } );
    form.hidden = true;
    let editing = null;
    let saving = Promise.resolve();
    let lastSent = null;
    let savedUntil = 0;
    let wasWaiting = false;
    // The form as it was filled or last saved, to compare with; see readSnapshot.
    let baseline = '';

    function nameEditor( groupName ) {
        form.setAttribute( 'aria-label', groupName ? `Edit ${groupName}` : 'New group' );
        close.setAttribute( 'aria-label', groupName ? `Close ${groupName}` : 'Close new group' );
    }

    // A name saved before the limit keeps its length until it is saved again, so the count can read over it.
    function showNameCount() {
        const { length } = name.value;
        nameCount.textContent = `${length}/${NAME_MAX}`;
        nameCount.classList.toggle( 'over', length > NAME_MAX );
    }

    // What the group would be, with the cap in minutes whatever its unit, so a change typed and then undone isn't one.
    function readSnapshot() {
        return JSON.stringify( {
            name: name.value.trim(),
            earnSites: siteLists.earn.readSorted(),
            spendSites: siteLists.spend.readSorted(),
            rate: rate.peek(),
            ...limits.readLoose()
        } );
    }

    function hasChanges() {
        return Boolean( editing ) && readSnapshot() !== baseline;
    }

    function noteChange() {
        showNameCount();
        clearProblems();
        prompt.hide();
        status.replaceChildren();
    }

    function markInvalid( input ) {
        for ( const field of form.querySelectorAll( '.field' ) ) field.setAttribute( 'aria-invalid', String( field === input ) );
    }

    function showProblem( input, text ) {
        const list = Object.values( siteLists ).find( siteList => siteList.has( input ) );
        if ( list ) list.showProblem( input, text );
        else problem.show( text );
        markInvalid( input );
    }

    function clearProblems() {
        problem.clear();
        for ( const siteList of Object.values( siteLists ) ) siteList.clearProblems();
        markInvalid( null );
    }

    function readNumbers() {
        const { rate: minutes, ...rateProblem } = rate.read();
        if ( !minutes ) return rateProblem;
        const { values, ...limitProblem } = limits.read();
        return values ? { values: { ...minutes, ...values } } : limitProblem;
    }

    function readDraft() {
        const earn = siteLists.earn.read();
        if ( !earn.sites ) return earn;
        const spend = siteLists.spend.read();
        if ( !spend.sites ) return spend;
        const { values, ...numberProblem } = readNumbers();
        if ( !values ) return numberProblem;
        if ( name.value.trim().length > NAME_MAX ) return { input: name, text: `Keep the name to ${NAME_MAX} characters or fewer.` };
        const isComplete = name.value.trim() && ( editing.saved || ( earn.sites.length > 0 && spend.sites.length > 0 ) );
        if ( !isComplete ) {
            if ( !name.value.trim() ) return { input: name, text: 'Give the group a name.' };
            const missing = earn.sites.length === 0 ? siteLists.earn : siteLists.spend;
            const label = missing === siteLists.earn ? `an ${LABELS.earnSite}` : `a ${LABELS.spendSite}`;
            return { input: missing.firstInput(), text: `Add ${label}.` };
        }
        return { group: earnedTime.normalizeGroup( {
            id: editing.id, name: name.value, earnSites: earn.sites, spendSites: spend.sites, ...values
        } ) };
    }

    function showStatus() {
        if ( !editing ) return;
        const seconds = getWaitSeconds( editing.id );
        if ( wasWaiting && !seconds ) savedUntil = Date.now() + SAVED_SHOWN_MS;
        wasWaiting = Boolean( seconds );
        if ( seconds ) status.replaceChildren( `Applies in ${formatWait( seconds )}` );
        else if ( Date.now() < savedUntil ) status.replaceChildren( createIcon( 'check' ), 'Saved' );
        else status.replaceChildren();
    }

    function flashSaved() {
        savedUntil = Date.now() + SAVED_SHOWN_MS;
        showStatus();
        setTimeout( showStatus, SAVED_SHOWN_MS + 50 );
    }

    function showResult( result ) {
        if ( !result || !editing ) return;
        if ( result.text ) {
            lastSent = null;
            showFailure( result );
            return;
        }
        if ( result.group ) {
            if ( !result.isWaiting ) editing.saved = result.group;
            else if ( !editing.saved ) editing.isWaitingNew = true;
            nameEditor( result.group.name );
            syncSites( result.group );
            baseline = readSnapshot();
        }
        if ( result.isWaiting ) showStatus();
        else if ( result.group ) flashSaved();
    }

    // Sites kept on the block list leave the editor too, so they aren't asked about again.
    function syncSites( group ) {
        for ( const role of [ 'earn', 'spend' ] ) {
            const shownSites = siteLists[ role ].read().sites || [];
            if ( shownSites.some( entry => !group[ `${role}Sites` ].includes( entry ) ) ) siteLists[ role ].set( group[ `${role}Sites` ] );
        }
    }

    // Resolves to whether the group was saved or its change is waiting; false while a problem or question shows.
    function save() {
        saving = saving.then( async () => {
            if ( !editing || !prompt.element.hidden ) return false;
            clearProblems();
            const result = readDraft();
            if ( !result.group ) {
                showProblem( result.input, result.text );
                return false;
            }
            const sent = JSON.stringify( result.group );
            if ( sent === lastSent || ( editing.saved && !hasChanges() ) ) {
                baseline = readSnapshot();
                flashSaved();
                return true;
            }
            lastSent = sent;
            const outcome = await onSave( result.group, editing.saved );
            showResult( outcome );
            return Boolean( outcome?.group );
        } ).catch( error => {
            lastSent = null;
            console.error( 'Main page: Error saving an earned time group:', error );
            problem.show( 'Couldn\u2019t save it. Try again.' );
            return false;
        } );
        return saving;
    }

    form.addEventListener( 'submit', event => {
        event.preventDefault();
        save();
    } );
    form.addEventListener( 'input', noteChange );

    function showFailure( failure ) {
        if ( !failure ) return;
        const input = failure.role && siteLists[ failure.role ].findInput( failure.entry );
        if ( input ) showProblem( input, failure.text );
        else {
            problem.show( failure.text );
            markInvalid( null );
        }
    }

    function fill( values ) {
        name.value = values.name;
        showNameCount();
        siteLists.earn.set( values.earnSites );
        siteLists.spend.set( values.spendSites );
        rate.set( values );
        limits.set( values );
    }

    // `isSaved` is false for a new group that is still waiting to be added.
    // Resolves to whether it opened, since leaving a group with unsaved changes asks first.
    async function open( group, { isSaved = Boolean( group ), isFocused = true } = {} ) {
        const leaving = editing;
        if ( leaving && leaving.id !== group?.id && ( !await mayLeave() || editing !== leaving ) ) return false;
        const values = group || { ...earnedTime.DEFAULTS, name: '', earnSites: [], spendSites: [] };
        editing = { id: group?.id || createGroupId(), saved: isSaved ? group : null, isWaitingNew: Boolean( group ) && !isSaved };
        nameEditor( group?.name );
        fill( values );
        baseline = readSnapshot();
        lastSent = group ? JSON.stringify( earnedTime.normalizeGroup( group ) ) : null;
        savedUntil = 0;
        wasWaiting = false;
        clearProblems();
        prompt.hide();
        form.hidden = false;
        showStatus();
        onOpen( editing.id );
        if ( isFocused ) name.focus();
        return true;
    }

    // A new group left as it opened just goes; one with anything in it asks like a saved group. Save carries on only
    // once it saved, or its change is waiting; a problem, such as a missing site, keeps the group open and shown.
    async function mayLeave() {
        if ( !hasChanges() ) return true;
        const isNew = !editing.saved && !editing.isWaitingNew;
        const groupName = editing.saved?.name || name.value.trim();
        const choice = await askInDialog( {
            title: 'Unsaved changes',
            text: isNew
                ? `The new group${groupName ? ` \u201c${groupName}\u201d` : ''} isn\u2019t saved yet.`
                : `\u201c${groupName}\u201d has changes that aren\u2019t saved.`,
            choices: [
                { value: 'cancel', label: 'Cancel' },
                { value: 'discard', label: 'Discard' },
                { value: 'save', label: 'Save', variant: 'primary' }
            ],
            focusValue: 'save'
        } );
        if ( choice === 'save' ) return save();
        return choice === 'discard';
    }

    // Closing a saved group drops changes that weren't saved, after asking. `isAsking` is false when the group is
    // being deleted.
    async function closeEditor( { isAsking = true } = {} ) {
        await saving;
        const closing = editing;
        if ( !closing ) return;
        if ( isAsking && ( !await mayLeave() || editing !== closing ) ) return;
        form.hidden = true;
        editing = null;
        onClose( closing.id );
    }

    // A new group that waited is saved once its change applies.
    function noteGroups( groups ) {
        const saved = editing && groups.find( group => group.id === editing.id );
        if ( !saved || editing.saved ) return;
        editing.saved = saved;
        editing.isWaitingNew = false;
    }

    return {
        element: form, open, close: closeEditor, save, showResult, showStatus, noteGroups, ask: prompt.ask,
        getEditingId: () => editing?.id
    };
}

// ---------- the list ----------

export function createEarnedTimeSection( { signal, announce } ) {
    const list = createElement( 'ul', { className: 'box rows', attributes: { 'aria-label': LABELS.groups } } );
    const listProblem = createProblemLine();
    const counts = new Map();
    let groups = [];
    let balances = {};
    let loans = {};
    let focusAfterLoad = null;
    // The open group's card. It is kept, not drawn again, so typing in the editor is never interrupted.
    let openRow = null;

    function getPendingIds() {
        return getSlowChangeIds().filter( id => id.startsWith( EDIT_PREFIX ) || id.startsWith( DELETE_PREFIX ) );
    }

    // `unblock` are block list entries to remove first, because the person chose this group over them.
    async function applyGroup( group, unblock ) {
        for ( const entry of unblock ) await requestFromWorker( { type: 'removeUrl', url: entry } );
        const [ latest, blockedUrls ] = await Promise.all( [ readGroups(), readBlockList() ] );
        const others = latest.filter( other => other.id !== group.id );
        const [ problem ] = [ ...earnedTime.findGroupProblems( group, others ), ...describeBlockListClashes( group, blockedUrls ) ];
        if ( problem ) return problem;
        const index = latest.findIndex( other => other.id === group.id );
        await saveGroups( index === -1 ? [ ...latest, group ] : latest.map( other => ( other.id === group.id ? group : other ) ) );
        return null;
    }

    // Taking a site off the block list weakens it, so that waits too.
    async function commitGroup( group, previous, unblock ) {
        if ( earnedTime.isWeakerGroup( group, previous ) || unblock.length > 0 ) {
            startSlowChange( `${EDIT_PREFIX}${group.id}`, {
                seconds: WEAKENING_SECONDS,
                value: JSON.stringify( { group, unblock } ),
                apply: () => listProblem.guard( async () => {
                    const failure = await applyGroup( group, unblock );
                    if ( failure ) throw new Error( failure.text );
                    announce( `Changes to ${group.name} saved.` );
                }, `Couldn\u2019t save ${group.name}.` )
            } );
            announce( `Changes to ${group.name} apply in ${WEAKENING_SECONDS} seconds.` );
            await refresh();
            return { group, isWaiting: true };
        }
        let failure = null;
        const isSaved = await listProblem.guard( async () => { failure = await applyGroup( group, [] ); }, 'Couldn\u2019t save it.' );
        if ( failure ) return failure;
        if ( !isSaved ) return { text: 'Couldn\u2019t save it. Try again.' };
        cancelSlowChange( `${EDIT_PREFIX}${group.id}` );
        announce( previous ? `${group.name} saved.` : `${group.name} added.` );
        await refresh();
        return { group };
    }

    function askAboutBlockList( group, previous, clashes ) {
        const unblock = [ ...new Set( clashes.map( clash => clash.blockEntry ) ) ];
        const roles = [ ...new Set( clashes.map( clash => clash.role ) ) ];
        const label = roles.length === 1 && roles[ 0 ] === 'earn' ? LABELS.earnSite : LABELS.spendSite;
        const article = label === LABELS.earnSite ? 'an' : 'a';
        const [ first ] = clashes;
        const text = clashes.length === 1
            ? `${getEntryTitle( first.entry )} is on the block list, which hard-blocks it. ` +
                `Make it ${article} ${label} and take it off the block list, or keep it hard-blocked?`
            : `${clashes.map( clash => getEntryTitle( clash.entry ) ).join( ', ' )} are on the block list, which hard-blocks them. ` +
                'Move them into this group and off the block list, or keep them hard-blocked?';
        const without = {
            ...group,
            earnSites: group.earnSites.filter( entry => !clashes.some( clash => clash.role === 'earn' && clash.entry === entry ) ),
            spendSites: group.spendSites.filter( entry => !clashes.some( clash => clash.role === 'spend' && clash.entry === entry ) )
        };
        editor.ask( text, [
            {
                label: clashes.length === 1 ? `Make it ${article} ${label}` : 'Move them into this group',
                isPrimary: true,
                onSelect: () => commitGroup( group, previous, unblock ).then( editor.showResult )
            },
            {
                label: clashes.length === 1 ? 'Keep it hard-blocked' : 'Keep them hard-blocked',
                onSelect: () => commitGroup( without, previous, [] ).then( editor.showResult )
            }
        ] );
    }

    // Compared with what is saved, not with a change still waiting, so waiting can't be skipped.
    async function saveGroup( group ) {
        const [ problem ] = earnedTime.findGroupProblems( group, groups.filter( other => other.id !== group.id ) );
        if ( problem ) return problem;
        const previous = ( await readGroups() ).find( other => other.id === group.id ) || null;
        const clashes = earnedTime.findBlockListClashes( group, await readBlockList() );
        if ( clashes.length > 0 ) {
            askAboutBlockList( group, previous, clashes );
            return null;
        }
        return commitGroup( group, previous, [] );
    }

    async function deleteGroup( group ) {
        const isDeleted = await listProblem.guard( async () => {
            const latest = await readGroups();
            await saveGroups( latest.filter( other => other.id !== group.id ) );
        }, `Couldn\u2019t delete ${group.name}.` );
        if ( isDeleted ) announce( `${group.name} deleted.` );
    }

    async function askToDeleteGroup( group ) {
        const balanceMs = getGroupBalance( group );
        const kind = !earnedTime.isOwing( balanceMs ) ? 'earned' : isBorrowing( group ) ? LABELS.borrowed : LABELS.owed;
        const amount = earnedTime.formatDurationWords( balanceMs );
        const isDeleting = await askToDelete( {
            title: `Delete \u201c${group.name}\u201d?`,
            text: amount === '0 min' ? '' : `Its ${amount} ${kind} will be discarded.`
        } );
        if ( !isDeleting || !groups.some( other => other.id === group.id ) ) return;
        if ( editor.getEditingId() === group.id ) editor.close( { isAsking: false } );
        // Without Spend sites, deleting a group can't open anything, so it needn't wait.
        if ( group.spendSites.length === 0 ) {
            focusAfterLoad = { key: null };
            deleteGroup( group ).then( refresh );
            return;
        }
        focusAfterLoad = { key: group.id, name: `Keep ${group.name}` };
        startSlowChange( `${DELETE_PREFIX}${group.id}`, { seconds: WEAKENING_SECONDS, apply: () => deleteGroup( group ) } );
        announce( `${group.name} will be deleted in ${WEAKENING_SECONDS} seconds.` );
    }

    function getGroupBalance( group ) {
        return balances[ group.id ] || 0;
    }

    function isBorrowing( group ) {
        return loans[ group.id ] > 0;
    }

    // The balance in words, such as "Earned 14 min 34 s" or "Owes 6 min", with only the amount stressed.
    function createBalance( group ) {
        const balanceMs = getGroupBalance( group );
        const balance = createElement( 'span', { className: 'head-balance' } );
        let word = 'Earned';
        if ( earnedTime.isOwing( balanceMs ) && isBorrowing( group ) ) {
            word = 'Borrowed';
            balance.classList.add( 'borrowed' );
            balance.title = 'Borrowed: spending below zero, up to the loan';
        } else if ( earnedTime.isOwing( balanceMs ) ) {
            word = 'Owes';
            balance.classList.add( 'owed' );
            balance.title = 'Owed: earned time fills this first, and Spend sites wait until nothing is owed';
        }
        balance.append( `${word} `, createElement( 'b', { children: [ earnedTime.formatDurationWords( balanceMs ) ] } ) );
        return balance;
    }

    // The name, then details that show in full or not at all (see fitDetails). A waiting change shows instead of the
    // details, and always shows.
    function createHeadText( name, details, { isStatus = false } = {} ) {
        return [
            createElement( 'span', { className: 'head-name', attributes: { title: name }, children: [ name ] } ),
            createElement( 'span', { className: isStatus ? 'head-status' : 'head-details', children: [ details ].flat() } )
        ];
    }

    function fitDetails() {
        for ( const head of list.querySelectorAll( '.group-head' ) ) {
            const details = head.querySelector( '.head-details' );
            if ( !details ) continue;
            details.hidden = false;
            const name = head.querySelector( '.head-name' );
            details.hidden = name.scrollWidth > name.clientWidth;
        }
    }

    function createPendingRow( group, changeId, text, keepLabel ) {
        const count = createElement( 'span', { className: 'num', children: [ getSlowChange( changeId ).remaining ] } );
        counts.set( changeId, count );
        const keep = createButton( {
            label: keepLabel,
            ariaLabel: `${keepLabel} ${group.name}`,
            variant: 'flat',
            onClick() {
                focusAfterLoad = { key: group.id, name: `Edit ${group.name}` };
                cancelSlowChange( changeId );
                if ( editor.getEditingId() === group.id && changeId.startsWith( EDIT_PREFIX ) ) {
                    const saved = groups.find( other => other.id === group.id );
                    if ( saved ) editor.open( saved, { isFocused: false } );
                    else editor.close( { isAsking: false } );
                }
            }
        } );
        return createCard( group.id, [ createOpenButton( group, createHeadText( group.name, [ text, count, ' s' ], { isStatus: true } ) ), keep ] );
    }

    function createCard( id, headChildren ) {
        if ( openRow?.dataset.key === id ) {
            updateHead( openRow, headChildren );
            return openRow;
        }
        const row = createRow( id, [ createElement( 'div', { className: 'group-head', children: headChildren } ) ] );
        row.classList.add( 'group-card' );
        return row;
    }

    // Keeps the focus on the same control when the open card's head is drawn again.
    function updateHead( row, children ) {
        const head = row.querySelector( '.group-head' );
        const focusedName = head.contains( document.activeElement ) ? document.activeElement.getAttribute( 'aria-label' ) : null;
        head.replaceChildren( ...children );
        if ( focusedName ) [ ...head.querySelectorAll( 'button' ) ].find( button => button.getAttribute( 'aria-label' ) === focusedName )?.focus();
    }

    // A new group has no row yet, so it opens in a card of its own at the end of the list.
    function createDraftCard( id ) {
        const button = createElement( 'button', {
            className: 'row-open',
            attributes: { type: 'button', 'aria-label': 'Close new group', 'aria-expanded': 'true' },
            children: createHeadText( 'New group', `Add a name, ${LABELS.earnSites.toLowerCase()} and ${LABELS.spendSites.toLowerCase()}` )
        } );
        button.addEventListener( 'click', () => editor.close() );
        return createCard( id, [ button ] );
    }

    function placeEditor( id ) {
        const row = [ ...list.children ].find( ( { dataset } ) => dataset.key === id ) || createDraftCard( id );
        if ( openRow && openRow !== row ) {
            openRow.classList.remove( 'open' );
            if ( !isListed( openRow.dataset.key ) ) openRow.remove();
        }
        openRow = row;
        row.classList.add( 'open' );
        row.append( editor.element );
        if ( !row.isConnected ) {
            list.querySelector( 'li:not([data-key])' )?.remove();
            list.append( row );
        }
        refreshExpanded();
    }

    // The whole row opens the group's editor, showing a change that is still waiting.
    function createOpenButton( group, headText ) {
        const isOpen = editor.getEditingId() === group.id;
        const button = createElement( 'button', {
            className: 'row-open',
            attributes: { type: 'button', 'aria-label': `Edit ${group.name}`, 'aria-expanded': String( isOpen ) },
            children: [ ...headText, createBalance( group ) ]
        } );
        button.addEventListener( 'click', async () => {
            if ( editor.getEditingId() === group.id ) {
                editor.close();
                return;
            }
            const waiting = getSlowChange( `${EDIT_PREFIX}${group.id}` );
            const isSaved = groups.some( other => other.id === group.id );
            if ( await editor.open( waiting ? JSON.parse( waiting.value ).group : group, { isSaved } ) ) {
                editor.element.scrollIntoView?.( { block: 'nearest' } );
            }
        } );
        return button;
    }

    function createDeleteButton( group ) {
        const button = createButton( {
            ariaLabel: `Delete ${group.name}`,
            variant: 'quiet icon-only',
            children: [ createIcon( 'trash' ) ],
            onClick() {
                const latest = groups.find( other => other.id === group.id );
                if ( latest ) askToDeleteGroup( latest );
            }
        } );
        button.classList.add( 'danger', 'group-delete' );
        return button;
    }

    // Every saved group's head ends with its delete button, open or not, unless it is already being deleted.
    function refreshExpanded() {
        const openId = editor.getEditingId();
        for ( const head of list.querySelectorAll( '.group-head' ) ) {
            const key = head.closest( 'li' ).dataset.key;
            head.querySelector( ':scope > .row-open' )?.setAttribute( 'aria-expanded', String( key === openId ) );
            const group = !getSlowChange( `${DELETE_PREFIX}${key}` ) ? groups.find( other => other.id === key ) : null;
            const shown = head.querySelector( ':scope > .group-delete' );
            if ( group && shown?.getAttribute( 'aria-label' ) !== `Delete ${group.name}` ) {
                shown?.remove();
                head.append( createDeleteButton( group ) );
            } else if ( !group ) shown?.remove();
        }
        fitDetails();
    }

    // A new group that waits isn't saved yet, so its row comes from the change itself.
    // A saved group or a new one waiting to be added; a new group's card is only there while it is open.
    function isListed( id ) {
        return groups.some( group => group.id === id ) || findWaitingNewGroups().some( group => group.id === id );
    }

    function findWaitingNewGroups() {
        return getPendingIds()
            .filter( id => id.startsWith( EDIT_PREFIX ) && !groups.some( group => id === `${EDIT_PREFIX}${group.id}` ) )
            .map( id => JSON.parse( getSlowChange( id ).value ).group );
    }

    function createNewGroupRow( group ) {
        return createPendingRow( group, `${EDIT_PREFIX}${group.id}`, 'Adding in ', 'Don\u2019t add' );
    }

    function createGroupRow( group ) {
        if ( getSlowChange( `${DELETE_PREFIX}${group.id}` ) ) {
            return createPendingRow( group, `${DELETE_PREFIX}${group.id}`, 'Deleting in ', 'Keep' );
        }
        if ( getSlowChange( `${EDIT_PREFIX}${group.id}` ) ) {
            return createPendingRow( group, `${EDIT_PREFIX}${group.id}`, 'Changes apply in ', 'Keep as it is' );
        }
        return createCard( group.id, [ createOpenButton( group, createHeadText( group.name, describeGroup( group ) ) ) ] );
    }

    function moveFocus() {
        const { key, name } = focusAfterLoad;
        focusAfterLoad = null;
        const row = [ ...list.children ].find( ( { dataset } ) => dataset.key === key );
        const target = row && [ ...row.querySelectorAll( 'button' ) ].find( button => button.getAttribute( 'aria-label' ) === name );
        ( target || row?.querySelector( 'button' ) || newGroup ).focus();
    }

    async function load() {
        const [ saved, answer ] = await Promise.all( [ readGroups(), requestFromWorker( { type: 'getEarnedBalances' } ) ] );
        if ( signal.aborted ) return;
        groups = saved;
        balances = answer.balances || {};
        loans = answer.loans || {};
        counts.clear();
        for ( const id of getPendingIds() ) {
            if ( id.startsWith( DELETE_PREFIX ) && !groups.some( group => id === `${DELETE_PREFIX}${group.id}` ) ) cancelSlowChange( id );
        }
        const rows = [ ...groups.map( createGroupRow ), ...findWaitingNewGroups().map( createNewGroupRow ) ];
        if ( openRow && !rows.includes( openRow ) ) rows.push( createDraftCard( openRow.dataset.key ) );
        replaceRows( list, rows.length > 0 ? rows : [ createEmptyRow(
            'No groups yet.'
        ) ] );
        editor.noteGroups( groups );
        refreshExpanded();
        if ( focusAfterLoad ) moveFocus();
    }

    if ( typeof ResizeObserver === 'function' ) {
        const sizes = new ResizeObserver( fitDetails );
        sizes.observe( list );
        signal.addEventListener( 'abort', () => sizes.disconnect() );
    }

    const refresh = createRefresher( () => load().catch( error => {
        console.error( 'Main page: Error loading earned time groups:', error );
        listProblem.show( 'Couldn\u2019t load your groups. Reload this page to try again.' );
    } ) );

    function showPending() {
        const pending = getPendingIds();
        const isSame = pending.length === counts.size && pending.every( id => counts.has( id ) );
        if ( !isSame ) refresh();
        else for ( const [ id, count ] of counts ) count.textContent = getSlowChange( id ).remaining;
        editor.showStatus();
    }

    const newGroup = createButton( {
        children: [ createIcon( 'plus' ), 'Add group' ],
        variant: 'add-group',
        async onClick() {
            if ( await editor.open( null ) ) editor.element.scrollIntoView?.( { block: 'nearest' } );
        }
    } );
    const editor = createEditor( {
        onSave: saveGroup,
        onOpen: placeEditor,
        onClose( id ) {
            const hadFocus = editor.element.contains( document.activeElement ) || openRow?.contains( document.activeElement ) ||
                document.activeElement === document.body;
            editor.element.remove();
            openRow?.classList.remove( 'open' );
            openRow = null;
            refreshExpanded();
            const row = isListed( id ) ? [ ...list.children ].find( ( { dataset } ) => dataset.key === id ) : null;
            if ( !row ) refresh();
            if ( hadFocus ) ( row?.querySelector( '.row-open' ) || newGroup ).focus();
        },
        getWaitSeconds: id => getSlowChange( `${EDIT_PREFIX}${id}` )?.remaining
    } );
    const resetBadge = createButton( {
        label: 'Reset position',
        variant: 'quiet',
        ariaLabel: 'Reset the on-page badge position',
        async onClick() {
            const isReset = await listProblem.guard(
                () => chrome.storage.local.remove( earnedTime.INDICATOR_POSITIONS_KEY ), 'Couldn\u2019t reset the badge.'
            );
            if ( isReset ) announce( 'The badge is back in the bottom-left corner on every site.' );
        }
    } );
    const element = createSection( {
        title: LABELS.groups,
        action: newGroup,
        children: [
            list, listProblem.element,
            createElement( 'div', { className: 'inline-field', children: [
                createElement( 'span', { className: 'small muted', children: [ 'On-page badge' ] } ), resetBadge
            ] } )
        ]
    } );
    watchSlowChanges( showPending, signal );
    dropUnfinishedGroups().catch( error => console.error( 'Main page: Error removing unfinished earned time groups:', error ) );
    return { element, refresh };
}
