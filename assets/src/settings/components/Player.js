/**
 * A transcription's audio and its timed transcript, kept in step: click a
 * sentence to seek, the sentence being spoken is highlighted.
 */
import { Button, Icon, Spinner, TextControl } from '@wordpress/components';
import { forwardRef, memo, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { check, close, pencil } from '@wordpress/icons';
import { nameSpeaker, seg, vs } from '../lib/api';
import { apiUrl } from '../lib/config';
import { clock } from '../lib/format';
import { wordIndexAt } from '../../shared/words';

/** A playable URL for a transcription: its delivery audio, with a media token. */
export function useAudioUrl( transcriptionId, enabled = true ) {
	const [ url, setUrl ] = useState( null );
	const [ error, setError ] = useState( '' );
	useEffect( () => {
		setUrl( null );
		setError( '' );
		if ( ! transcriptionId || ! enabled ) return;
		let live = true;
		vs( `transcriptions/${ seg( transcriptionId ) }/media-token` ).then(
			( r ) => live && setUrl( `${ apiUrl }/v1/transcriptions/${ seg( transcriptionId ) }/audio?kind=delivery&format=mp3&media=${ encodeURIComponent( r.token ) }` ),
			( e ) => live && setError( e.message )
		);
		return () => {
			live = false;
		};
	}, [ transcriptionId, enabled ] );
	return { url, error };
}

export const AudioPlayer = forwardRef( function AudioPlayer( { src, onTime }, ref ) {
	const frame = useRef( 0 );
	useEffect( () => () => window.cancelAnimationFrame( frame.current ), [] );
	if ( ! src ) return null;
	// While it plays, the time is read on every frame: the browser's own event is too coarse to follow words.
	const follow = ( audio ) => {
		window.cancelAnimationFrame( frame.current );
		const loop = () => {
			onTime?.( audio.currentTime );
			if ( ! audio.paused && ! audio.ended ) frame.current = window.requestAnimationFrame( loop );
		};
		loop();
	};
	return (
		// eslint-disable-next-line jsx-a11y/media-has-caption -- The transcript below is the caption.
		<audio
			ref={ ref }
			className="vsa-audio"
			controls
			preload="metadata"
			src={ src }
			onPlay={ ( e ) => follow( e.currentTarget ) }
			onTimeUpdate={ ( e ) => onTime?.( e.currentTarget.currentTime ) }
			onSeeked={ ( e ) => onTime?.( e.currentTarget.currentTime ) }
		/>
	);
} );

/**
 * Each sentence's timed words, from the segments it is made of. A sentence
 * whose words don't spell its text (it was corrected) gets none.
 *
 * @param {Object} transcript VocalStack's transcript: `segments` (with `words`) and `sentences` (with `seqs`).
 * @return {Object} Sentence id → [ { start, end, text } ].
 */
export function wordsOf( transcript ) {
	const bySeq = new Map( ( transcript?.segments ?? [] ).map( ( g ) => [ g.seq, g.words ?? [] ] ) );
	const squash = ( text ) => String( text ?? '' ).replace( /\s+/g, ' ' ).trim();
	const out = {};
	for ( const s of transcript?.sentences ?? [] ) {
		const words = ( s.seqs ?? [] )
			.flatMap( ( seq ) => bySeq.get( seq ) ?? [] )
			.filter( ( w ) => String( w.text ?? '' ).trim() && ( w.start + w.end ) / 2 >= s.start && ( w.start + w.end ) / 2 <= s.end )
			.map( ( w ) => ( { start: w.start, end: w.end, text: String( w.text ).trim() } ) );
		if ( words.length && squash( words.map( ( w ) => w.text ).join( ' ' ) ) === squash( s.text ) ) out[ s.sentenceId ] = words;
	}
	return out;
}

/** One sentence; `word` is the index of the word being spoken, or -1. Re-renders only when that changes. */
const Sentence = memo(
	forwardRef( function Sentence( { sentence, words, active, word, onSeek }, ref ) {
		return (
			<span
				ref={ ref }
				className={ `vsa-transcript__sentence${ active ? ' is-current' : '' }` }
				role="button"
				tabIndex={ 0 }
				onClick={ ( e ) => onSeek?.( Number( e.target.dataset?.start ?? sentence.start ) ) }
				onKeyDown={ ( e ) => ( e.key === 'Enter' || e.key === ' ' ) && ( e.preventDefault(), onSeek?.( sentence.start ) ) }
			>
				{ words
					? words.map( ( w, i ) => (
							<span key={ i } data-start={ w.start } className={ `vsa-transcript__word${ active && i === word ? ' is-current' : '' }` }>
								{ w.text }{ ' ' }
							</span>
					  ) )
					: `${ sentence.text } ` }
			</span>
		);
	} )
);

/** Sentences grouped into paragraphs: a new one per speaker or after a 2.5 s pause. */
export function paragraphs( sentences ) {
	const out = [];
	let prev = null;
	for ( const s of sentences ) {
		if ( ! prev || s.speaker !== prev.speaker || s.start - prev.end > 2.5 ) out.push( [] );
		out[ out.length - 1 ].push( s );
		prev = s;
	}
	return out;
}

function SpeakerName( { index, name, onRename } ) {
	const [ editing, setEditing ] = useState( false );
	const [ value, setValue ] = useState( name ?? '' );
	/* translators: %d: speaker number */
	const fallback = sprintf( __( 'Speaker %d', 'vocalstack' ), index + 1 );
	if ( ! onRename || ! editing ) {
		return (
			<span className="vsa-speaker">
				{ name || fallback }
				{ onRename && (
					<Button icon={ pencil } size="small" label={ __( 'Name this speaker', 'vocalstack' ) } onClick={ () => setEditing( true ) } />
				) }
			</span>
		);
	}
	const save = async () => {
		await onRename( index, value.trim() || null );
		setEditing( false );
	};
	return (
		<span className="vsa-speaker is-editing">
			<TextControl
				label={ __( 'Speaker name', 'vocalstack' ) }
				hideLabelFromVision
				value={ value }
				onChange={ setValue }
				onKeyDown={ ( e ) => e.key === 'Enter' && save() }
				__nextHasNoMarginBottom
			/>
			<Button icon={ check } size="small" label={ __( 'Save name', 'vocalstack' ) } onClick={ save } />
			<Button icon={ close } size="small" label={ __( 'Cancel', 'vocalstack' ) } onClick={ () => setEditing( false ) } />
		</span>
	);
}

/**
 * The timed transcript.
 *
 * @param {Object}   props
 * @param {Array}    props.sentences  [{ sentenceId, start, end, speaker, text }].
 * @param {boolean}  props.labelled   Speakers were identified.
 * @param {Object}   props.names      Speaker index → name.
 * @param {number}   props.time       The audio's current time.
 * @param {Function} props.onSeek     Seek the audio.
 * @param {Function} props.onRename   Name a speaker (index, name), or undefined.
 * @param {Object}   props.words      Sentence id → its timed words, where known: the word being spoken is highlighted.
 */
export function Transcript( { sentences, labelled, names = {}, time = 0, onSeek, onRename, words = {} } ) {
	const groups = useMemo( () => paragraphs( sentences ), [ sentences ] );
	const current = useRef( null );
	const activeId = sentences.find( ( s ) => time >= s.start && time < s.end )?.sentenceId;
	useEffect( () => {
		current.current?.scrollIntoView?.( { block: 'nearest', behavior: 'smooth' } );
	}, [ activeId ] );
	if ( ! sentences.length ) {
		return <p className="vsa-muted">{ __( 'No transcript yet.', 'vocalstack' ) }</p>;
	}
	return (
		<div className="vsa-transcript">
			{ groups.map( ( group ) => {
				const first = group[ 0 ];
				return (
					<div className="vsa-transcript__para" key={ first.sentenceId }>
						<div className="vsa-transcript__meta">
							<button type="button" className="vsa-transcript__time" onClick={ () => onSeek?.( first.start ) }>
								{ clock( first.start ) }
							</button>
							{ labelled && first.speaker >= 0 && <SpeakerName index={ first.speaker } name={ names[ first.speaker ] } onRename={ onRename } /> }
						</div>
						<p>
							{ group.map( ( s ) => {
								const active = s.sentenceId === activeId;
								return (
									<Sentence
										key={ s.sentenceId }
										ref={ active ? current : undefined }
										sentence={ s }
										words={ words[ s.sentenceId ] }
										active={ active }
										word={ active && words[ s.sentenceId ] ? wordIndexAt( words[ s.sentenceId ], time ) : -1 }
										onSeek={ onSeek }
									/>
								);
							} ) }
						</p>
					</div>
				);
			} ) }
		</div>
	);
}

/**
 * A transcription's player and transcript, loading both. `lang` reads a translation.
 */
export function TranscriptView( { transcriptionId, lang, canName = true, playable = true } ) {
	const audioRef = useRef();
	const [ time, setTime ] = useState( 0 );
	const [ data, setData ] = useState( null );
	const [ error, setError ] = useState( '' );
	const { url, error: audioError } = useAudioUrl( transcriptionId, playable );

	const load = useCallback( async () => {
		setError( '' );
		try {
			setData( await vs( `transcriptions/${ seg( transcriptionId ) }/transcript`, { query: { lang } } ) );
		} catch ( e ) {
			setError( e.message );
		}
	}, [ transcriptionId, lang ] );

	useEffect( () => {
		setData( null );
		load();
	}, [ load ] );

	// A translation's words are not the ones that were timed.
	const words = useMemo( () => ( lang ? {} : wordsOf( data ) ), [ data, lang ] );
	const names = useMemo( () => Object.fromEntries( ( data?.speakers ?? [] ).map( ( s, i ) => [ s.index ?? s.speaker ?? i, s.name ] ) ), [ data ] );

	const rename = async ( index, name ) => {
		await nameSpeaker( { transcriptionId, index }, name );
		await load();
	};

	const seek = useCallback( ( t ) => {
		if ( audioRef.current ) {
			audioRef.current.currentTime = t;
			audioRef.current.play?.().catch( () => {} );
		}
	}, [] );

	const sentences = useMemo( () => ( data?.sentences ?? [] ).filter( ( s ) => s.status !== 'dropped' && ! s.suppressed && String( s.text ?? '' ).trim() ), [ data ] );

	return (
		<div className="vsa-recording">
			{ playable && ( url ? <AudioPlayer ref={ audioRef } src={ url } onTime={ setTime } /> : ! audioError && <Spinner /> ) }
			{ audioError && <p className="vsa-muted">{ audioError }</p> }
			{ error && <p className="vsa-error">{ error }</p> }
			{ ! data && ! error && <Spinner /> }
			{ data && (
				<Transcript
					sentences={ sentences }
					labelled={ data.speakerLabels !== 'off' && sentences.some( ( s ) => s.speaker >= 0 ) }
					names={ names }
					time={ time }
					words={ words }
					onSeek={ seek }
					onRename={ canName && ! lang ? rename : undefined }
				/>
			) }
		</div>
	);
}

export { Icon };
