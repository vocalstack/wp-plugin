/**
 * New transcription: upload a file (it goes into the Media Library), a link,
 * or a live stream VocalStack pulls.
 */
import apiFetch from '@wordpress/api-fetch';
import { Button, CheckboxControl, FormFileUpload, Modal, Notice, RadioControl, SelectControl, TextControl, ToggleControl } from '@wordpress/components';
import { useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { languageOptions, loadLinks, SPEAKER_OPTIONS, useLanguages } from '../lib/account';
import { errorMessage, seg, vs, wp } from '../lib/api';
import config, { maxUploadSize } from '../lib/config';
import { navigate } from '../lib/router';
import { bareUrl, bytes } from '../lib/format';
import { ErrorNotice } from '../components/ui';
import LiveRecorder from '../components/LiveRecorder';
import ListeningLanguages from '../components/ListeningLanguages';
import { canTranslate, newSettings, siteTranslate, useLastLanguage } from '../lib/defaults';
import { canCaptureTab, requestStream } from '../../widgets/shared/capture';

/** `1:30`, `90` or `1:02:03` as seconds; null when empty or not a time. */
export function seconds( text ) {
	const parts = String( text ?? '' ).trim().split( ':' );
	if ( ! parts[ 0 ] || parts.length > 3 || parts.some( ( p ) => ! /^\d+(\.\d+)?$/.test( p ) ) ) return null;
	return parts.reduce( ( total, p ) => total * 60 + parseFloat( p ), 0 );
}

export default function NewTranscription( { onClose, onCreated } ) {
	const languages = useLanguages();
	const [ kind, setKind ] = useState( 'upload' );
	const [ name, setName ] = useState( '' );
	const [ language, setLanguage ] = useState( '' );
	const pickLanguage = useLastLanguage( language, setLanguage );
	const [ translate, setTranslate ] = useState( siteTranslate );
	// A list's recordings (a podcast feed, a playlist), as many as were loaded, and which are ticked.
	const [ picked, setPicked ] = useState( () => new Set() );
	const [ speakers, setSpeakers ] = useState( 'auto' );
	const [ file, setFile ] = useState( null );
	const [ url, setUrl ] = useState( '' );
	const [ liveSource, setLiveSource ] = useState( 'mic' );
	const [ probe, setProbe ] = useState( null );
	const [ busy, setBusy ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const [ recording, setRecording ] = useState( null );
	const [ summary, setSummary ] = useState( Boolean( config.autoSummary ) );
	const [ from, setFrom ] = useState( '' );
	const [ to, setTo ] = useState( '' );
	// The transcription this account already has of the link, once found.
	const [ existing, setExisting ] = useState( null );

	const tooBig = file && maxUploadSize && file.size > maxUploadSize;

	const upload = async () => {
		setBusy( 'upload' );
		setError( '' );
		try {
			const body = new window.FormData();
			body.append( 'file', file, file.name );
			if ( name ) body.append( 'title', name );
			const attachment = await apiFetch( { path: '/wp/v2/media', method: 'POST', body } );
			await wp( `media/${ attachment.id }/transcribe`, { method: 'POST', data: { language, speakers, translate } } );
			const links = await loadLinks( true );
			const tid = Object.keys( links ).find( ( id ) => links[ id ].attachmentId === attachment.id );
			onCreated( tid );
		} catch ( e ) {
			setError( errorMessage( e ) );
			setBusy( '' );
		}
	};

	const checkLink = async () => {
		setBusy( 'probe' );
		setError( '' );
		setProbe( null );
		try {
			const r = await vs( 'transcriptions/probe', { query: { url: url.trim() } } );
			setProbe( r );
			// The first batch of a list is ticked; later batches are added unticked.
			setPicked( new Set( ( r?.media ?? [] ).filter( ( m ) => m.kind !== 'live' ).map( ( m ) => m.url ) ) );
			if ( r?.kind === 'live' ) {
				setKind( 'live' );
				setLiveSource( 'stream' );
			}
		} catch ( e ) {
			// A link the probe can't read may still transcribe; let the create call decide.
			setProbe( { kind: 'unknown', error: errorMessage( e ) } );
		} finally {
			setBusy( '' );
		}
	};

	/** The next recordings of a list VocalStack reads 10 at a time. */
	const loadMore = async () => {
		setBusy( 'more' );
		setError( '' );
		try {
			const r = await vs( 'transcriptions/probe', { query: { url: url.trim(), cursor: probe.nextCursor } } );
			const known = new Set( ( probe.media ?? [] ).map( ( m ) => m.url ) );
			setProbe( { ...probe, media: [ ...( probe.media ?? [] ), ...( r?.media ?? [] ).filter( ( m ) => ! known.has( m.url ) ) ], nextCursor: r?.nextCursor ?? null } );
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( '' );
		}
	};

	const fromLink = async ( again = false ) => {
		const startS = seconds( from );
		const endS = seconds( to );
		if ( ( from.trim() && startS === null ) || ( to.trim() && endS === null ) || ( startS !== null && endS !== null && endS <= startS ) ) {
			setError( __( 'Write the part to transcribe as times, such as 1:30 and 12:00, the end after the start.', 'vocalstack' ) );
			return;
		}
		setBusy( 'link' );
		setError( '' );
		try {
			if ( ! again ) {
				// Transcribing a link twice is paid twice: say so when this account already has it.
				const found = await vs( 'transcriptions/lookup', { query: { url: url.trim() } } ).catch( () => null );
				if ( found?.transcription ) {
					setExisting( found.transcription );
					setBusy( '' );
					return;
				}
			}
			const part = { ...( startS !== null ? { startS } : {} ), ...( endS !== null ? { endS } : {} ) };
			const urls = probe?.media?.length ? probe.media.filter( ( m ) => picked.has( m.url ) ).map( ( m ) => m.url ) : [ url.trim() ];
			if ( ! urls.length ) {
				setError( __( 'Tick the recordings to transcribe.', 'vocalstack' ) );
				setBusy( '' );
				return;
			}
			let first = null;
			for ( const u of urls ) {
				const t = await vs( 'transcriptions', {
					method: 'POST',
					idempotent: true,
					data: { url: u, keepVideo: true, ...( name && urls.length === 1 ? { name } : {} ), ...part, settings: newSettings( { language, speakers, summary, translate } ) },
				} );
				first ??= t.id;
			}
			onCreated( first );
		} catch ( e ) {
			setError( errorMessage( e ) );
			setBusy( '' );
		}
	};

	const live = async () => {
		setBusy( 'live' );
		setError( '' );
		const fromBrowser = liveSource !== 'stream';
		let stream = null;
		if ( fromBrowser ) {
			// Ask for the audio first, so a refusal leaves nothing behind on the account.
			try {
				stream = await requestStream( liveSource );
			} catch ( e ) {
				setError(
					e?.name === 'NoTabAudio'
						? __( 'That share had no sound. Share a browser tab and tick “Share tab audio”.', 'vocalstack' )
						: __( 'The browser did not allow the audio. Allow it from the address bar, then try again.', 'vocalstack' )
				);
				setBusy( '' );
				return;
			}
		}
		try {
			const t = await vs( 'transcriptions/live', {
				method: 'POST',
				idempotent: true,
				data: {
					name: name || __( 'Live transcription', 'vocalstack' ),
					source: fromBrowser ? { kind: 'mic' } : { kind: 'stream', url: url.trim() },
					keepVideo: true,
					settings: newSettings( { language, speakers, summary, translate, live: fromBrowser } ),
				},
			} );
			const grant = await vs( `transcriptions/${ seg( t.id ) }/start`, { method: 'POST', idempotent: true, data: { keepVideo: true } } );
			if ( fromBrowser ) {
				setRecording( { stream, transcriptionId: t.id, streamUrl: grant.streamUrl } );
				setBusy( '' );
				return;
			}
			onCreated( t.id );
		} catch ( e ) {
			stream?.getTracks().forEach( ( track ) => track.stop() );
			setError( errorMessage( e ) );
			setBusy( '' );
		}
	};

	if ( recording ) {
		return (
			<Modal title={ name || __( 'Live transcription', 'vocalstack' ) } onRequestClose={ () => {} } isDismissible={ false } shouldCloseOnClickOutside={ false } shouldCloseOnEsc={ false } className="vsa-modal" size="medium">
				<LiveRecorder stream={ recording.stream } transcriptionId={ recording.transcriptionId } streamUrl={ recording.streamUrl } onFinished={ () => onCreated( recording.transcriptionId ) } />
			</Modal>
		);
	}

	const common = (
		<>
			<TextControl label={ __( 'Name', 'vocalstack' ) } value={ name } onChange={ setName } maxLength={ 80 } help={ __( 'Optional. VocalStack names it from the file or link otherwise.', 'vocalstack' ) } __nextHasNoMarginBottom />
			<div className="vsa-grid-2">
				<SelectControl label={ __( 'Spoken language', 'vocalstack' ) } value={ language } options={ languageOptions( languages ) } onChange={ pickLanguage } __nextHasNoMarginBottom />
				<SelectControl label={ __( 'Speaker labels', 'vocalstack' ) } value={ speakers } options={ SPEAKER_OPTIONS } onChange={ setSpeakers } __nextHasNoMarginBottom />
			</div>
			{ canTranslate() && (
			<fieldset className="vsa-fieldset">
				<legend>{ __( 'Translate into', 'vocalstack' ) }</legend>
				<ListeningLanguages
					value={ translate }
					onChange={ setTranslate }
					languages={ languages }
					max={ 10 }
					voices={ false }
					label={ __( 'Translate into', 'vocalstack' ) }
					empty={ __( 'None: translations are made when someone asks for them.', 'vocalstack' ) }
				/>
			</fieldset>
			) }
		</>
	);

	return (
		<Modal title={ __( 'New transcription', 'vocalstack' ) } onRequestClose={ onClose } className="vsa-modal" size="medium">
			<RadioControl
				className="vsa-segmented"
				label={ __( 'Source', 'vocalstack' ) }
				hideLabelFromVision
				selected={ kind }
				options={ [
					{ value: 'upload', label: __( 'Upload file', 'vocalstack' ) },
					{ value: 'link', label: __( 'From URL', 'vocalstack' ) },
					{ value: 'live', label: __( 'Live', 'vocalstack' ) },
				] }
				onChange={ ( v ) => {
					setKind( v );
					setError( '' );
				} }
			/>

			{ kind === 'upload' && (
				<div className="vsa-form">
					<p className="vsa-muted">{ __( 'The file is added to the Media Library and transcribed there, like any audio or video you upload.', 'vocalstack' ) }</p>
					<div className="vsa-file">
						<FormFileUpload accept="audio/*,video/*" onChange={ ( e ) => setFile( e.target.files?.[ 0 ] ?? null ) } render={ ( { openFileDialog } ) => (
							<Button variant="secondary" onClick={ openFileDialog }>
								{ file ? __( 'Choose another file', 'vocalstack' ) : __( 'Choose a file', 'vocalstack' ) }
							</Button>
						) } />
						{ file && <span>{ `${ file.name } · ${ bytes( file.size ) }` }</span> }
					</div>
					{ tooBig && (
						<Notice status="warning" isDismissible={ false }>
							{ /* translators: %s: size */ sprintf( __( 'This site accepts uploads up to %s.', 'vocalstack' ), bytes( maxUploadSize ) ) }
						</Notice>
					) }
					{ common }
				</div>
			) }

			{ kind === 'link' && (
				<div className="vsa-form">
					<div className="vsa-inline">
						<TextControl
							label={ __( 'Link to audio or video', 'vocalstack' ) }
							type="url"
							value={ url }
							onChange={ ( v ) => {
								setUrl( v );
								setProbe( null );
								setExisting( null );
							} }
							placeholder="https://"
							help={ __( 'A file’s address, or a page VocalStack can read media from, such as YouTube.', 'vocalstack' ) }
							__nextHasNoMarginBottom
						/>
						<Button variant="secondary" onClick={ checkLink } disabled={ ! url.trim() || Boolean( busy ) } isBusy={ busy === 'probe' }>
							{ __( 'Check link', 'vocalstack' ) }
						</Button>
					</div>
					{ ( probe?.media?.length > 1 || probe?.nextCursor ) && (
						<div className="vsa-episodes">
							<p className="vsa-muted">
								{ /* translators: %d: number of recordings ticked */ sprintf( __( 'This link lists several recordings. Each one ticked becomes its own transcription, billed on its own (%d ticked).', 'vocalstack' ), picked.size ) }
							</p>
							<div className="vsa-episodes__actions">
								<Button variant="link" onClick={ () => setPicked( new Set( probe.media.filter( ( m ) => m.kind !== 'live' ).map( ( m ) => m.url ) ) ) }>
									{ __( 'Tick all', 'vocalstack' ) }
								</Button>
								<Button variant="link" onClick={ () => setPicked( new Set() ) }>
									{ __( 'Untick all', 'vocalstack' ) }
								</Button>
							</div>
							<ul className="vsa-episodes__list">
								{ probe.media.map( ( m ) => (
									<li key={ m.url }>
										<CheckboxControl
											label={ m.title || bareUrl( m.url ) }
											checked={ picked.has( m.url ) }
											disabled={ m.kind === 'live' }
											onChange={ ( on ) =>
												setPicked( ( was ) => {
													const next = new Set( was );
													if ( on ) next.add( m.url );
													else next.delete( m.url );
													return next;
												} )
											}
											__nextHasNoMarginBottom
										/>
									</li>
								) ) }
							</ul>
							{ probe.nextCursor && (
								<Button variant="secondary" onClick={ loadMore } isBusy={ busy === 'more' } disabled={ Boolean( busy ) }>
									{ __( 'Load more', 'vocalstack' ) }
								</Button>
							) }
						</div>
					) }
					{ probe?.error && <Notice status="warning" isDismissible={ false }>{ probe.error }</Notice> }
					{ existing && (
						<Notice status="info" isDismissible={ false }>
							{ /* translators: %s: the transcription's name */ sprintf( __( 'You already have a transcription of this link: %s. Transcribing it again is billed again.', 'vocalstack' ), existing.name ) }{ ' ' }
							<Button variant="link" onClick={ () => onCreated( existing.id ) }>
								{ __( 'Open it', 'vocalstack' ) }
							</Button>
						</Notice>
					) }
					<div className="vsa-grid-2">
						<TextControl label={ __( 'From (optional)', 'vocalstack' ) } value={ from } onChange={ setFrom } placeholder="0:00" help={ __( 'Transcribe only a part: you pay for that part.', 'vocalstack' ) } __nextHasNoMarginBottom />
						<TextControl label={ __( 'To (optional)', 'vocalstack' ) } value={ to } onChange={ setTo } placeholder={ __( 'the end', 'vocalstack' ) } __nextHasNoMarginBottom />
					</div>
					{ common }
					<ToggleControl label={ __( 'Write a title and summary', 'vocalstack' ) } checked={ summary } onChange={ setSummary } __nextHasNoMarginBottom />
				</div>
			) }

			{ kind === 'live' && (
				<div className="vsa-form">
					<Notice status="info" isDismissible={ false }>
						{ __( 'To put a live recording on a broadcast, use the Live tab.', 'vocalstack' ) }{ ' ' }
						<Button variant="link" onClick={ () => { onClose(); navigate( '/live' ); } }>
							{ __( 'Open Live', 'vocalstack' ) }
						</Button>
					</Notice>
					{ probe?.kind === 'live' && <Notice status="info" isDismissible={ false }>{ __( 'This link is a live stream, so it is transcribed live.', 'vocalstack' ) }</Notice> }
					<RadioControl
						label={ __( 'Audio', 'vocalstack' ) }
						selected={ liveSource }
						options={ [
							{ value: 'mic', label: __( 'Microphone in this browser', 'vocalstack' ) },
							...( canCaptureTab() ? [ { value: 'tab', label: __( 'A browser tab’s sound (Chrome and Edge)', 'vocalstack' ) } ] : [] ),
							{ value: 'stream', label: __( 'A stream VocalStack pulls (YouTube live, Icecast, HLS, RTMP)', 'vocalstack' ) },
						] }
						onChange={ setLiveSource }
					/>
					{ liveSource === 'stream' && (
						<TextControl label={ __( 'Stream URL', 'vocalstack' ) } type="url" value={ url } onChange={ setUrl } placeholder="https://" __nextHasNoMarginBottom />
					) }
					<p className="vsa-muted">
							{ liveSource === 'stream'
								? __( 'Live audio is billed per minute while it records. Stop it from the transcription when you are done.', 'vocalstack' )
								: __( 'Live audio is billed per minute while it records. The transcript appears as you speak; press Stop when you are done.', 'vocalstack' ) }
						</p>
					{ common }
				</div>
			) }

			<ErrorNotice error={ error } />

			<div className="vsa-modal-actions">
				<Button variant="tertiary" onClick={ onClose }>
					{ __( 'Cancel', 'vocalstack' ) }
				</Button>
				{ kind === 'upload' && (
					<Button variant="primary" disabled={ ! file || tooBig || Boolean( busy ) } isBusy={ busy === 'upload' } onClick={ upload }>
						{ __( 'Upload and transcribe', 'vocalstack' ) }
					</Button>
				) }
				{ kind === 'link' && (
					<Button variant="primary" disabled={ ! url.trim() || Boolean( busy ) } isBusy={ busy === 'link' } onClick={ () => fromLink( Boolean( existing ) ) }>
						{ existing ? __( 'Transcribe again', 'vocalstack' ) : __( 'Transcribe', 'vocalstack' ) }
					</Button>
				) }
				{ kind === 'live' && (
					<Button variant="primary" disabled={ ( liveSource === 'stream' && ! url.trim() ) || Boolean( busy ) } isBusy={ busy === 'live' } onClick={ live }>
						{ liveSource === 'stream' ? __( 'Start live transcription', 'vocalstack' ) : __( 'Start recording', 'vocalstack' ) }
					</Button>
				) }
			</div>
		</Modal>
	);
}
