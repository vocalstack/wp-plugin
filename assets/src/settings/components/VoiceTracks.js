/**
 * Spoken translations of a finished transcription: VocalStack reads the
 * translated transcript aloud, a track per language. A player's "Listen in"
 * menu speaks a line when a listener asks; rendering a track here has it
 * ready before anyone does.
 */
import { Button, Notice, SelectControl, Spinner } from '@wordpress/components';
import { useCallback, useEffect, useState } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { languageInfo, languageOptions, useLanguages } from '../lib/account';
import { errorMessage, seg, vs } from '../lib/api';
import { clock } from '../lib/format';
import { Chip, ErrorNotice } from './ui';

const POLL_MS = 5000;
const DONE = [ 'sealed', 'ready', 'done', 'failed', 'error' ];

export default function VoiceTracks( { transcriptionId } ) {
	const languages = useLanguages();
	const [ tracks, setTracks ] = useState( null );
	const [ lang, setLang ] = useState( '' );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	const path = `transcriptions/${ seg( transcriptionId ) }/voice`;

	const load = useCallback( () => vs( path ).then( ( r ) => setTracks( Array.isArray( r ) ? r : Object.values( r ?? {} ) ), ( e ) => setError( errorMessage( e ) ) ), [ path ] );
	useEffect( () => {
		load();
	}, [ load ] );

	const pending = ( tracks ?? [] ).some( ( t ) => ! DONE.includes( t.state ) && ! t.error );
	useEffect( () => {
		if ( ! pending ) return;
		const timer = setInterval( load, POLL_MS );
		return () => clearInterval( timer );
	}, [ pending, load ] );

	const render = async () => {
		setBusy( true );
		setError( '' );
		try {
			// Stock voices only: a cloned voice needs each speaker's consent, which is given in VocalStack.
			await vs( path, { method: 'POST', idempotent: true, data: { langs: [ lang ], voices: 'synthetic' } } );
			setLang( '' );
			await load();
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( false );
		}
	};

	const voiced = languages.filter( ( l ) => l.voice );
	const have = new Set( ( tracks ?? [] ).map( ( t ) => t.lang ) );

	return (
		<div className="vsa-form vsa-narrow">
			<p className="vsa-muted">
				{ __( 'VocalStack can read this transcription aloud in another language, each speaker in a different voice. Rendering a language is billed to your VocalStack account; a transcription holds up to 10 languages.', 'vocalstack' ) }
			</p>
			<ErrorNotice error={ error } onRemove={ () => setError( '' ) } />
			{ tracks === null && ! error && <Spinner /> }
			{ tracks?.length === 0 && <p className="vsa-muted">{ __( 'No spoken translations yet.', 'vocalstack' ) }</p> }
			{ tracks?.length > 0 && (
				<ul className="vsa-voices">
					{ tracks.map( ( t ) => {
						const info = languageInfo( languages, t.lang );
						return (
							<li key={ `${ t.lang }:${ t.voiceKey ?? '' }` }>
								<span>{ `${ info?.flag ? info.flag + ' ' : '' }${ info?.name ?? t.lang }` }</span>
								{ t.voices && <span className="vsa-muted">{ t.voices }</span> }
								{ t.durationS ? <span className="vsa-muted">{ clock( t.durationS ) }</span> : null }
								<Chip tone={ t.error ? 'error' : DONE.includes( t.state ) ? 'neutral' : 'info' }>{ t.error ? __( 'FAILED', 'vocalstack' ) : String( t.state ?? '' ).toUpperCase() }</Chip>
								{ t.error && <span className="vsa-error">{ t.error }</span> }
							</li>
						);
					} ) }
				</ul>
			) }
			{ voiced.length === 0 ? (
				<Notice status="info" isDismissible={ false }>{ __( 'The list of languages VocalStack can speak could not be loaded.', 'vocalstack' ) }</Notice>
			) : (
				<div className="vsa-inline">
					<SelectControl
						label={ __( 'Render a spoken translation in', 'vocalstack' ) }
						value={ lang }
						options={ [ { value: '', label: __( 'Choose a language…', 'vocalstack' ) }, ...languageOptions( voiced.filter( ( l ) => ! have.has( l.code ) ), { auto: false } ) ] }
						onChange={ setLang }
						__nextHasNoMarginBottom
					/>
					<Button variant="secondary" onClick={ render } isBusy={ busy } disabled={ busy || ! lang }>
						{ __( 'Render', 'vocalstack' ) }
					</Button>
				</div>
			) }
		</div>
	);
}
