( () => {
    'use strict';

    // Turning captions off makes the page forget the language.
    let lastLanguage = null;
    const labelOf = item => item.querySelector( '.vjs-menu-item-text' )?.textContent.trim() ?? '';

    function chooseLanguage( items ) {
        const language = ( document.documentElement.lang || 'en' ).replace( '_', '-' );
        const name = new Intl.DisplayNames( language, { type: 'language' } ).of( language.split( '-' )[ 0 ] ).toLowerCase();
        return items.find( item => labelOf( item ) === lastLanguage )
            ?? items.find( item => labelOf( item ).toLowerCase().startsWith( name ) )
            ?? items[ 0 ];
    }

    // Reads a Video.js captions menu, which has "off" and the languages, as one switch.
    function readCaptionMenu( { off, languages, isOn } ) {
        if ( !languages.length ) return null;
        const selected = languages.find( item => item.classList.contains( 'vjs-selected' ) );
        if ( selected ) lastLanguage = labelOf( selected );
        return { isOn, press: () => ( isOn ? off : chooseLanguage( languages ) ).click() };
    }

    globalThis.InfinityGauntletCaptionMenu = { readCaptionMenu };
} )();
