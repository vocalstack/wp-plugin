/**
 * Record a live transcription from this browser: the microphone or a tab's
 * audio, with the transcript as it is spoken. Shares the capture and socket
 * code with the public Record widget.
 */
import { Button, Notice } from '@wordpress/components';
import { useEffect, useRef, useState } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { capture } from '../../widgets/shared/capture';
import Publisher from '../../widgets/shared/publisher';
import { endedMessage, liveNotice, TIME_WARNING_S } from '../../widgets/shared/live-limits';
import { errorMessage, seg, vs } from '../lib/api';
import { dashboardUrl } from '../lib/config';
import { siteMaxSilenceS } from '../lib/defaults';
import { clock } from '../lib/format';

const RETRIES = 7;

/**
 * @param {Object}      props
 * @param {MediaStream} props.stream          The audio to send, already allowed by the user.
 * @param {string}      props.transcriptionId The live transcription to publish into.
 * @param {string}      props.streamUrl       Its socket URL.
 * @param {Function}    props.onFinished      Called when the recording has ended.
 * @param {boolean}     props.pausable        Offer Pause and Resume.
 */
export default function LiveRecorder( { stream, transcriptionId, streamUrl, onFinished, pausable = false } ) {
	const [ state, setState ] = useState( 'warming' );
	const [ sentences, setSentences ] = useState( [] );
	const [ draft, setDraft ] = useState( '' );
	const [ elapsed, setElapsed ] = useState( 0 );
	const [ level, setLevel ] = useState( 0 );
	const [ error, setError ] = useState( '' );
	const publisher = useRef( null );
	const capturer = useRef( null );
	const stateRef = useRef( state );
	stateRef.current = state;
	const [ paused, setPaused ] = useState( false );
	const pausedRef = useRef( false );
	const [ pausing, setPausing ] = useState( false );
	// The recording's limits as VocalStack holds them: a plan upgrade made
	// while it runs moves `maxSeconds` later, so they are read again near the end.
	const limits = useRef( { maxSeconds: 0, maxSilenceS: siteMaxSilenceS() } );
	const [ notice, setNotice ] = useState( null );

	useEffect( () => {
		const started = performance.now();
		let lastRead = 0;
		const readLimits = () => {
			lastRead = performance.now();
			vs( `transcriptions/${ seg( transcriptionId ) }` ).then(
				( t ) => {
					const max = Number( t?.maxDurationS ) || 0;
					// Counted from the transcription's start, which came a moment before this recorder's.
					const since = Date.parse( t?.startedAt ?? '' );
					const offset = Number.isFinite( since ) ? Math.max( 0, ( Date.now() - since ) / 1000 - ( performance.now() - started ) / 1000 ) : 0;
					limits.current = {
						maxSeconds: max ? Math.max( 0, max - offset ) : 0,
						maxSilenceS: Number( t?.maxSilenceS ?? t?.settings?.maxSilenceS ) || limits.current.maxSilenceS,
					};
				},
				() => {}
			);
		};
		readLimits();
		const tick = setInterval( () => {
			const seconds = ( performance.now() - started ) / 1000;
			setElapsed( seconds );
			if ( pausedRef.current || ! [ 'recording', 'warming' ].includes( stateRef.current ) ) {
				setNotice( null );
				return;
			}
			const { maxSeconds, maxSilenceS } = limits.current;
			const next = liveNotice( { elapsed: seconds, maxSeconds, silent: publisher.current?.silentSeconds() ?? 0, maxSilenceS } );
			setNotice( ( was ) => ( was?.text === next?.text ? was : next ) );
			// Near the time limit, look again each minute: an upgrade extends it.
			if ( maxSeconds && maxSeconds - seconds <= TIME_WARNING_S && performance.now() - lastRead > 60000 ) {
				readLimits();
			}
		}, 500 );

		const reconnect = async () => {
			setState( 'reconnecting' );
			for ( let attempt = 0; attempt < RETRIES; attempt++ ) {
				await new Promise( ( r ) => setTimeout( r, Math.min( 15000, 1000 * 2 ** attempt ) ) );
				if ( stateRef.current !== 'reconnecting' ) {
					return;
				}
				try {
					const grant = await vs( `transcriptions/${ seg( transcriptionId ) }/publish-token`, { method: 'POST', data: { takeover: true } } );
					if ( grant.streamUrl ) {
						publisher.current.connect( grant.streamUrl );
						setState( 'warming' );
						return;
					}
				} catch {}
			}
			setError( __( 'The connection was lost. What was recorded so far is kept.', 'vocalstack' ) );
			setState( 'done' );
		};

		const pub = new Publisher( {
			ready: () => setState( ( s ) => ( s === 'stopping' ? s : 'recording' ) ),
			sentence: ( s ) =>
				setSentences( ( list ) => {
					const rest = list.filter( ( x ) => x.sentenceId !== s.sentenceId );
					return s.status === 'dropped' ? rest : [ ...rest, s ].sort( ( a, b ) => a.start - b.start );
				} ),
			draft: setDraft,
			done: ( reason ) => {
				const why = endedMessage( reason, limits.current.maxSilenceS );
				if ( why ) {
					setError( why );
					stop();
				}
			},
			error: ( frame ) => setError( frame.message || __( 'The recording failed.', 'vocalstack' ) ),
			dropped: () => {
				if ( [ 'warming', 'recording' ].includes( stateRef.current ) ) {
					reconnect();
				}
			},
		} );
		publisher.current = pub;

		capture( stream, {
			// While paused, the microphone keeps running but nothing is sent.
			chunk: ( samples ) => ! pausedRef.current && pub.send( samples ),
			level: ( l ) => setLevel( Math.min( 1, l * 1.6 ) ),
			ended: () => stop(),
		} ).then(
			( c ) => {
				capturer.current = c;
				pub.connect( streamUrl );
			},
			() => {
				setError( __( 'This browser can’t record audio here.', 'vocalstack' ) );
				setState( 'done' );
			}
		);

		return () => {
			clearInterval( tick );
			capturer.current?.stop();
			capturer.current = null;
			stream.getTracks().forEach( ( t ) => t.stop() );
			pub.close();
		};
		// The recording is set up once for this component's life.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [] );

	const stop = async () => {
		if ( [ 'stopping', 'done' ].includes( stateRef.current ) ) {
			return;
		}
		setState( 'stopping' );
		capturer.current?.stop();
		capturer.current = null;
		stream.getTracks().forEach( ( t ) => t.stop() );
		try {
			// eof ends the recording on VocalStack; the transcript is then finalised.
			await publisher.current?.finish();
		} catch ( e ) {
			setError( errorMessage( e ) );
		}
		setDraft( '' );
		setState( 'done' );
		onFinished();
	};

	const togglePause = async () => {
		setPausing( true );
		try {
			const next = ! pausedRef.current;
			await vs( `transcriptions/${ seg( transcriptionId ) }/${ next ? 'pause' : 'resume' }`, { method: 'POST' } );
			pausedRef.current = next;
			setPaused( next );
			if ( ! next ) {
				// VocalStack doesn't count time paused, and starts the silence count again at a resume.
				publisher.current?.resetSilence();
			}
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setPausing( false );
		}
	};

	const labels = {
		warming: __( 'Getting ready… you can start speaking.', 'vocalstack' ),
		recording: __( 'Recording', 'vocalstack' ),
		reconnecting: __( 'Connection lost. Reconnecting…', 'vocalstack' ),
		stopping: __( 'Finishing the transcript…', 'vocalstack' ),
		done: __( 'Done', 'vocalstack' ),
	};

	return (
		<div className="vsa-live-recorder">
			<div className="vsa-live-recorder__bar">
				<span className={ `vsa-live-recorder__dot is-${ state }` } aria-hidden="true" />
				<strong role="status">{ paused && state === 'recording' ? __( 'Paused', 'vocalstack' ) : labels[ state ] }</strong>
				<span className="vsa-live-recorder__time">{ clock( elapsed ) }</span>
				<span className="vsa-live-recorder__meter" aria-hidden="true">
					<span style={ { transform: `scaleX(${ level })` } } />
				</span>
				{ pausable && (
					<Button variant="secondary" onClick={ togglePause } disabled={ pausing || ! [ 'recording', 'warming' ].includes( state ) } isBusy={ pausing }>
						{ paused ? __( 'Resume', 'vocalstack' ) : __( 'Pause', 'vocalstack' ) }
					</Button>
				) }
				<Button variant="primary" isDestructive onClick={ stop } disabled={ [ 'stopping', 'done' ].includes( state ) } isBusy={ state === 'stopping' }>
					{ __( 'Stop', 'vocalstack' ) }
				</Button>
			</div>
			{ notice && ! error && (
				<Notice status="warning" isDismissible={ false } className="vsa-live-recorder__notice">
					{ notice.text }
					{ notice.kind === 'time' && (
						<>
							{ ' ' }
							<Button variant="link" href={ `${ dashboardUrl }/billing?open=premium` } target="_blank" rel="noopener noreferrer">
								{ __( 'Longer recordings come with a bigger plan. Upgrade now and this recording carries on.', 'vocalstack' ) }
							</Button>
						</>
					) }
				</Notice>
			) }
			{ error && (
				<Notice status="warning" isDismissible={ false }>
					{ error }
				</Notice>
			) }
			<div className="vsa-live-recorder__transcript" aria-live="polite">
				{ sentences.length === 0 && ! draft && <p className="vsa-muted">{ __( 'The transcript appears here as you speak.', 'vocalstack' ) }</p> }
				{ sentences.map( ( s ) => (
					<p key={ s.sentenceId }>{ s.text }</p>
				) ) }
				{ draft && <p className="vsa-muted">{ draft }</p> }
			</div>
		</div>
	);
}
