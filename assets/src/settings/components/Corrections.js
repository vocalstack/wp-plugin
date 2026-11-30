/**
 * Correct a transcript: retype a line, have VocalStack listen to a line again
 * in another language, and undo any correction from the history.
 *
 * VocalStack corrects by segment (the stretches the recogniser committed), so
 * the editor shows segments, not sentences: a sentence can span two of them.
 */
import { Button, Notice, SelectControl, Spinner, TextareaControl } from '@wordpress/components';
import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { __, _n, sprintf } from '@wordpress/i18n';
import { languageOptions, useLanguages } from '../lib/account';
import { errorMessage, seg, vs, wp } from '../lib/api';
import { clock, when } from '../lib/format';
import { AudioPlayer, useAudioUrl } from './Player';
import { ErrorNotice } from './ui';

/**
 * @param {Object}   props
 * @param {string}   props.transcriptionId The transcription.
 * @param {number}   [props.attachmentId]  Its Media Library file: the copy saved with it is refreshed after a change.
 * @param {boolean}  [props.playable]      Whether the audio can be played beside the lines.
 */
export default function Corrections( { transcriptionId, attachmentId, playable = true } ) {
	const languages = useLanguages();
	const audio = useRef();
	const { url } = useAudioUrl( transcriptionId, playable );
	const onSeek = url
		? ( t ) => {
				if ( ! audio.current ) return;
				audio.current.currentTime = t;
				audio.current.play?.().catch( () => {} );
		  }
		: undefined;
	const [ segments, setSegments ] = useState( null );
	const [ history, setHistory ] = useState( [] );
	const [ drafts, setDrafts ] = useState( {} );
	const [ lang, setLang ] = useState( '' );
	const [ busy, setBusy ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const [ saved, setSaved ] = useState( '' );
	const base = `transcriptions/${ seg( transcriptionId ) }`;

	const load = useCallback( async () => {
		const [ transcript, corrections ] = await Promise.all( [ vs( `${ base }/transcript` ), vs( `${ base }/corrections`, { query: { limit: 50 } } ) ] );
		setSegments( transcript.segments ?? [] );
		setHistory( corrections.corrections ?? [] );
	}, [ base ] );

	useEffect( () => {
		load().catch( ( e ) => setError( errorMessage( e ) ) );
	}, [ load ] );

	const run = async ( what, work, done ) => {
		setBusy( what );
		setError( '' );
		setSaved( '' );
		try {
			await work();
			// The copy this site keeps with a Media Library file follows VocalStack's.
			if ( attachmentId ) await wp( `media/${ attachmentId }/resync`, { method: 'POST' } ).catch( () => {} );
			await load();
			setSaved( done );
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( '' );
		}
	};

	const changed = Object.entries( drafts ).filter( ( [ seq, text ] ) => text !== ( segments ?? [] ).find( ( s ) => String( s.seq ) === seq )?.text );

	const save = () =>
		run(
			'save',
			async () => {
				await vs( `${ base }/corrections`, { method: 'POST', data: { lines: changed.map( ( [ seq, to ] ) => ( { seq: Number( seq ), to: to.trim() } ) ) } } );
				setDrafts( {} );
			},
			__( 'Corrections saved.', 'vocalstack' )
		);

	const reread = ( seq ) =>
		run( `reread:${ seq }`, () => vs( `${ base }/retranscribe`, { method: 'POST', data: { seqs: [ seq ], lang } } ), __( 'The line was read again.', 'vocalstack' ) );

	const undo = ( id ) => run( `undo:${ id }`, () => vs( `corrections/${ seg( id ) }/revert`, { method: 'POST' } ), __( 'The correction was undone.', 'vocalstack' ) );

	if ( ! segments ) return error ? <ErrorNotice error={ error } /> : <Spinner />;

	const standing = history.filter( ( c ) => ! c.revertedAt && c.kind !== 'speaker' );

	return (
		<div className="vsa-corrections">
			<p className="vsa-muted">
				{ __( 'Retype a line and save. Spoken translations keep to what was said: a line rewritten with words the audio does not have is read and exported as corrected, but voiced as heard.', 'vocalstack' ) }
			</p>
			<div className="vsa-toolbar">
				<SelectControl
					label={ __( 'Heard in the wrong language? Read a line again in', 'vocalstack' ) }
					value={ lang }
					options={ [ { value: '', label: __( 'Choose a language…', 'vocalstack' ) }, ...languageOptions( languages, { auto: false } ) ] }
					onChange={ setLang }
					__nextHasNoMarginBottom
				/>
				<Button variant="primary" onClick={ save } isBusy={ busy === 'save' } disabled={ Boolean( busy ) || ! changed.length }>
					{ changed.length
						? /* translators: %d: number of lines */ sprintf( _n( 'Save %d correction', 'Save %d corrections', changed.length, 'vocalstack' ), changed.length )
						: __( 'Save corrections', 'vocalstack' ) }
				</Button>
			</div>
			<ErrorNotice error={ error } onRemove={ () => setError( '' ) } />
			{ saved && <Notice status="success" onRemove={ () => setSaved( '' ) }>{ saved }</Notice> }

			{ url && <AudioPlayer ref={ audio } src={ url } /> }
			<div className="vsa-corrections__lines">
				{ segments.map( ( s ) => {
					const draft = drafts[ s.seq ];
					const dirty = draft !== undefined && draft !== s.text;
					return (
						<div key={ s.seq } className={ `vsa-corrections__line${ dirty ? ' is-dirty' : '' }${ s.corrected ? ' is-corrected' : '' }` }>
							<button type="button" className="vsa-transcript__time" onClick={ () => onSeek?.( s.start ) } disabled={ ! onSeek }>
								{ clock( s.start ) }
							</button>
							<TextareaControl
								/* translators: %s: time in the audio */
								label={ sprintf( __( 'Line at %s', 'vocalstack' ), clock( s.start ) ) }
								hideLabelFromVision
								rows={ 1 }
								value={ draft ?? s.text }
								disabled={ ! s.settled || Boolean( busy ) }
								onChange={ ( text ) => setDrafts( ( d ) => ( { ...d, [ s.seq ]: text } ) ) }
								help={ s.settled ? undefined : __( 'Still being transcribed.', 'vocalstack' ) }
								__nextHasNoMarginBottom
							/>
							{ lang && s.settled && (
								<Button variant="tertiary" size="compact" onClick={ () => reread( s.seq ) } isBusy={ busy === `reread:${ s.seq }` } disabled={ Boolean( busy ) }>
									{ __( 'Read again', 'vocalstack' ) }
								</Button>
							) }
						</div>
					);
				} ) }
			</div>

			<h3>{ __( 'Corrections made', 'vocalstack' ) }</h3>
			{ standing.length === 0 ? (
				<p className="vsa-muted">{ __( 'None yet.', 'vocalstack' ) }</p>
			) : (
				<ul className="vsa-corrections__history">
					{ standing.map( ( c ) => (
						<li key={ c.id }>
							<span className="vsa-corrections__change">
								<del>{ c.from }</del> <ins>{ c.to || __( '(removed)', 'vocalstack' ) }</ins>
							</span>
							<span className="vsa-muted">
								{ [ c.actor?.displayName, when( c.appliedAt ), c.voiced === false ? __( 'voiced as heard', 'vocalstack' ) : null ].filter( Boolean ).join( ' · ' ) }
							</span>
							<Button variant="tertiary" size="compact" onClick={ () => undo( c.id ) } isBusy={ busy === `undo:${ c.id }` } disabled={ Boolean( busy ) }>
								{ __( 'Undo', 'vocalstack' ) }
							</Button>
						</li>
					) ) }
				</ul>
			) }
		</div>
	);
}
