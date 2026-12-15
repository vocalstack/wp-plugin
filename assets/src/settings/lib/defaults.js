/**
 * The settings a transcription started from the admin sends: what the form
 * chose, on top of the site's defaults (Settings → Transcription).
 */
import { useEffect, useRef } from '@wordpress/element';
import config from './config';
import { useMe } from './account';

/** Whether VocalStack's API takes `settings.translate` yet (it refuses settings it doesn't know). */
export const canTranslate = () => config.canTranslate !== false;

/** The site's "Translate into" languages. */
export const siteTranslate = () => ( Array.isArray( config.translate ) ? config.translate : [] );

/** Seconds of silence after which VocalStack ends a live recording this site starts. */
export const siteMaxSilenceS = () => Number( config.maxSilenceS ) || 600;

/**
 * VocalStack `settings` for a new transcription.
 *
 * @param {Object}   chosen
 * @param {string}   chosen.language    Spoken language, '' to detect.
 * @param {string}   chosen.speakers    `speakerLabels`.
 * @param {boolean}  [chosen.summary]   Ask for a title, a summary and its translations.
 * @param {string[]} [chosen.translate] Languages to translate into as it is transcribed.
 * @param {boolean}  [chosen.live]      A live recording captured in this browser: end it after the site's silence limit.
 */
export function newSettings( { language, speakers, summary = false, translate = [], live = false } ) {
	const settings = { speakerLabels: speakers };
	if ( language ) settings.spokenLanguage = language;
	if ( summary ) Object.assign( settings, { summary: true, title: true, summaryTranslations: true } );
	// Sent only when chosen: VocalStack before contract 2.7 refuses the field.
	const into = [ ...new Set( translate ) ].filter( ( code ) => code && code !== language ).slice( 0, 10 );
	if ( into.length && canTranslate() ) settings.translate = into;
	if ( live ) settings.maxSilenceS = siteMaxSilenceS();
	return settings;
}

/**
 * Start a language picker on the language this person last transcribed in
 * from WordPress (VocalStack's `me.lastLanguage`), until they pick one.
 *
 * @param {string}   language    The picker's value.
 * @param {Function} setLanguage Its setter.
 * @return {Function} Call when the person picks, so their choice stays.
 */
export function useLastLanguage( language, setLanguage ) {
	const me = useMe();
	const touched = useRef( false );
	useEffect( () => {
		if ( ! touched.current && ! language && typeof me?.lastLanguage === 'string' && me.lastLanguage ) {
			setLanguage( me.lastLanguage );
		}
		// Only when the account loads.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ me?.lastLanguage ] );
	return ( value ) => {
		touched.current = true;
		setLanguage( value );
	};
}
