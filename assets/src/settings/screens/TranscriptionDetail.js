/**
 * One transcription: player and timed transcript, translation, summary, share
 * links, its widget shortcode, exports, settings, and archive / restore / delete.
 */
import { Button, CheckboxControl, Notice, SelectControl, Spinner, TabPanel, TextControl } from '@wordpress/components';
import { useCallback, useEffect, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { arrowLeft } from '@wordpress/icons';
import { languageOptions, SPEAKER_OPTIONS, useLanguages, useLinks } from '../lib/account';
import { errorMessage, seg, vs } from '../lib/api';
import { adminPostUrl, exportNonce } from '../lib/config';
import { bytes, clock, hasPicture, isVideo } from '../lib/format';
import { navigate } from '../lib/router';
import { isRecording, jobLength, RUNNING, sourceLineOf, statusOf, txRow } from '../lib/tx';
import { TranscriptView } from '../components/Player';
import Corrections from '../components/Corrections';
import ShareLinks from '../components/ShareLinks';
import TranscriptionTags from '../components/Tags';
import TranscriptionMetadata from '../components/Metadata';
import VoiceTracks from '../components/VoiceTracks';
import ListeningLanguages from '../components/ListeningLanguages';
import { canTranslate } from '../lib/defaults';
import TranscriptionWidget from '../components/TranscriptionWidget';
import { ApiBadge, Chip, ErrorNotice, LangLabel, PageHeader, PurgeModal, RowIcon } from '../components/ui';

const POLL_MS = 5000;

export function BackLink( { to, children } ) {
	return (
		<Button className="vsa-back" variant="link" icon={ arrowLeft } onClick={ () => navigate( to ) }>
			{ children }
		</Button>
	);
}

/** The title, renamed in place. */
function Title( { value, onSave } ) {
	const [ editing, setEditing ] = useState( false );
	const [ draft, setDraft ] = useState( value );
	const [ busy, setBusy ] = useState( false );
	if ( ! editing ) {
		return (
			<span className="vsa-title-edit">
				{ value }
				<Button variant="link" onClick={ () => ( setDraft( value ), setEditing( true ) ) }>
					{ __( 'Rename', 'vocalstack' ) }
				</Button>
			</span>
		);
	}
	const save = async () => {
		setBusy( true );
		try {
			await onSave( draft.trim() );
			setEditing( false );
		} finally {
			setBusy( false );
		}
	};
	return (
		<span className="vsa-title-edit is-editing">
			<TextControl
				label={ __( 'Name', 'vocalstack' ) }
				hideLabelFromVision
				value={ draft }
				maxLength={ 80 }
				onChange={ setDraft }
				onKeyDown={ ( e ) => ( e.key === 'Enter' ? save() : e.key === 'Escape' && setEditing( false ) ) }
				__nextHasNoMarginBottom
			/>
			<Button variant="primary" size="compact" onClick={ save } isBusy={ busy } disabled={ ! draft.trim() || busy }>
				{ __( 'Save', 'vocalstack' ) }
			</Button>
			<Button variant="tertiary" size="compact" onClick={ () => setEditing( false ) }>
				{ __( 'Cancel', 'vocalstack' ) }
			</Button>
		</span>
	);
}

function Summary( { transcriptionId } ) {
	const [ summary, setSummary ] = useState( null );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	const load = useCallback( () => vs( `transcriptions/${ seg( transcriptionId ) }/summary` ).then( setSummary, ( e ) => setError( errorMessage( e ) ) ), [ transcriptionId ] );
	useEffect( () => {
		load();
	}, [ load ] );
	useEffect( () => {
		if ( summary?.state !== 'pending' ) return;
		const t = setTimeout( load, POLL_MS );
		return () => clearTimeout( t );
	}, [ summary, load ] );
	const request = async () => {
		setBusy( true );
		setError( '' );
		try {
			await vs( `transcriptions/${ seg( transcriptionId ) }/summarize`, { method: 'POST', idempotent: true } );
			await load();
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( false );
		}
	};
	if ( error ) return <ErrorNotice error={ error } />;
	if ( ! summary ) return <Spinner />;
	if ( summary.state === 'ready' ) {
		return (
			<div className="vsa-summary">
				{ summary.title && <h3>{ summary.title }</h3> }
				{ String( summary.summary ?? '' )
					.split( /\n{2,}/ )
					.map( ( p, i ) => (
						<p key={ i }>{ p }</p>
					) ) }
				{ Array.isArray( summary.keyPoints ) && summary.keyPoints.length > 0 && (
					<>
						<h4>{ __( 'Key points', 'vocalstack' ) }</h4>
						<ul className="vsa-summary__points">
							{ summary.keyPoints.map( ( point, i ) => (
								<li key={ i }>{ point }</li>
							) ) }
						</ul>
					</>
				) }
			</div>
		);
	}
	if ( summary.state === 'pending' ) {
		return (
			<p className="vsa-muted">
				<Spinner /> { __( 'Writing the summary…', 'vocalstack' ) }
			</p>
		);
	}
	return (
		<div>
			<p className="vsa-muted">{ __( 'No summary yet.', 'vocalstack' ) }</p>
			<Button variant="secondary" onClick={ request } isBusy={ busy } disabled={ busy }>
				{ __( 'Write a summary', 'vocalstack' ) }
			</Button>
		</div>
	);
}

function Exports( { transcriptionId, name, languages } ) {
	const [ lang, setLang ] = useState( '' );
	const [ timestamps, setTimestamps ] = useState( true );
	const [ speakers, setSpeakers ] = useState( true );
	const [ summary, setSummary ] = useState( false );
	// A translation is made in the background: wait for it here, then download.
	const [ translating, setTranslating ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const download = async ( format ) => {
		setError( '' );
		if ( lang ) {
			setTranslating( format );
			try {
				for ( let i = 0; i < 60; i++ ) {
					const read = await vs( `transcriptions/${ seg( transcriptionId ) }/transcript`, { query: { lang } } );
					if ( ! read?.translationPending ) break;
					await new Promise( ( r ) => setTimeout( r, 5000 ) );
				}
			} catch ( e ) {
				setError( errorMessage( e ) );
				setTranslating( '' );
				return;
			}
			setTranslating( '' );
		}
		// Waited here already: the download doesn't wait again (see AdminRoutes::export).
		window.location.assign( lang ? `${ link( format ) }&waited=1` : link( format ) );
	};
	const link = ( format ) =>
		`${ adminPostUrl }?${ new URLSearchParams( {
			action: 'vocalstack_export',
			transcription: transcriptionId,
			format,
			name: name || 'transcript',
			_wpnonce: exportNonce,
			...( lang ? { lang } : {} ),
			...( timestamps ? {} : { timestamps: 'off' } ),
			...( speakers ? {} : { speakers: 'off' } ),
			...( summary ? { summary: '1' } : {} ),
		} ) }`;
	const formats = [
		[ 'pdf', __( 'PDF document', 'vocalstack' ) ],
		[ 'xlsx', __( 'Excel spreadsheet', 'vocalstack' ) ],
		[ 'txt', __( 'Plain text', 'vocalstack' ) ],
		[ 'md', __( 'Markdown', 'vocalstack' ) ],
		[ 'srt', __( 'SRT subtitles', 'vocalstack' ) ],
		[ 'vtt', __( 'WebVTT subtitles', 'vocalstack' ) ],
		[ 'json', __( 'JSON (sentences, words, timings)', 'vocalstack' ) ],
	];
	return (
		<>
			<div className="vsa-toolbar vsa-export-options">
				<SelectControl label={ __( 'Language', 'vocalstack' ) } value={ lang } options={ languages } onChange={ setLang } help={ __( 'A translation is billed to your VocalStack account.', 'vocalstack' ) } __nextHasNoMarginBottom />
				<CheckboxControl label={ __( 'Timestamps', 'vocalstack' ) } checked={ timestamps } onChange={ setTimestamps } __nextHasNoMarginBottom />
				<CheckboxControl label={ __( 'Speaker names', 'vocalstack' ) } checked={ speakers } onChange={ setSpeakers } __nextHasNoMarginBottom />
				<CheckboxControl label={ __( 'Include the summary', 'vocalstack' ) } checked={ summary } onChange={ setSummary } __nextHasNoMarginBottom />
			</div>
			{ translating && <p className="vsa-muted">{ __( 'Translating… the download starts when it is ready.', 'vocalstack' ) }</p> }
			<ErrorNotice error={ error } />
			<ul className="vsa-exports">
			{ formats.map( ( [ format, label ] ) => (
				<li key={ format }>
					<Button variant="secondary" onClick={ () => download( format ) } isBusy={ translating === format } disabled={ Boolean( translating ) }>
						{ label }
					</Button>
				</li>
			) ) }
			</ul>
		</>
	);
}

function SettingsForm( { transcription, onSaved } ) {
	const languages = useLanguages();
	const [ language, setLanguage ] = useState( transcription.settings?.spokenLanguage ?? '' );
	const [ speakers, setSpeakers ] = useState( transcription.settings?.speakerLabels ?? 'off' );
	const [ translate, setTranslate ] = useState( transcription.settings?.translate ?? [] );
	const [ translateTouched, setTranslateTouched ] = useState( false );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	const [ saved, setSaved ] = useState( false );
	const save = async () => {
		setBusy( true );
		setError( '' );
		setSaved( false );
		try {
			const t = await vs( `transcriptions/${ seg( transcription.id ) }`, {
				method: 'PATCH',
				data: {
					settings: {
						spokenLanguage: language || null,
						speakerLabels: speakers,
						// Sent only when changed: VocalStack before contract 2.7 refuses the field.
						...( translateTouched && canTranslate() ? { translate: translate.filter( ( code ) => code !== language ) } : {} ),
					},
				},
			} );
			onSaved( t );
			setSaved( true );
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( false );
		}
	};
	return (
		<div className="vsa-form vsa-narrow">
			<p className="vsa-muted">
				{ transcription.live
					? __( 'These apply to this live transcription from now on.', 'vocalstack' )
					: __( 'These apply if the file is transcribed again. The current transcript keeps the settings it was made with.', 'vocalstack' ) }
			</p>
			<SelectControl label={ __( 'Spoken language', 'vocalstack' ) } value={ language } options={ languageOptions( languages ) } onChange={ setLanguage } __nextHasNoMarginBottom />
			<SelectControl label={ __( 'Speaker labels', 'vocalstack' ) } value={ speakers } options={ SPEAKER_OPTIONS } onChange={ setSpeakers } __nextHasNoMarginBottom />
			{ canTranslate() && (
			<fieldset className="vsa-fieldset">
				<legend>{ __( 'Translate into', 'vocalstack' ) }</legend>
				<p className="vsa-muted">{ __( 'A language added to a finished transcription is translated when someone reads it in that language. Billed to your VocalStack account; at most 10.', 'vocalstack' ) }</p>
				<ListeningLanguages
					value={ translate }
					onChange={ ( v ) => {
						setTranslate( v );
						setTranslateTouched( true );
					} }
					languages={ languages }
					max={ 10 }
					voices={ false }
					label={ __( 'Translate into', 'vocalstack' ) }
					empty={ __( 'None.', 'vocalstack' ) }
				/>
			</fieldset>
			) }
			<ErrorNotice error={ error } />
			{ saved && <Notice status="success" onRemove={ () => setSaved( false ) }>{ __( 'Settings saved.', 'vocalstack' ) }</Notice> }
			<div>
				<Button variant="primary" onClick={ save } isBusy={ busy } disabled={ busy }>
					{ __( 'Save settings', 'vocalstack' ) }
				</Button>
			</div>
		</div>
	);
}

/** Pause / resume / stop for a live transcription VocalStack is pulling. */
export function LiveControls( { transcriptionId, state, onChange } ) {
	const [ busy, setBusy ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const act = async ( action ) => {
		setBusy( action );
		setError( '' );
		try {
			if ( action === 'stop' && state === 'live' ) {
				// VocalStack stops a live transcription only once it is paused.
				await vs( `transcriptions/${ seg( transcriptionId ) }/pause`, { method: 'POST' } );
			}
			await vs( `transcriptions/${ seg( transcriptionId ) }/${ action }`, { method: 'POST', data: action === 'stop' ? { reason: 'Stopped from WordPress' } : undefined } );
			onChange();
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( '' );
		}
	};
	return (
		<div className="vsa-live-controls">
			<Chip tone={ state === 'live' ? 'live' : 'warning' }>{ state === 'live' ? __( 'LIVE', 'vocalstack' ) : __( 'PAUSED', 'vocalstack' ) }</Chip>
			{ state === 'live' ? (
				<Button variant="secondary" size="compact" onClick={ () => act( 'pause' ) } isBusy={ busy === 'pause' } disabled={ Boolean( busy ) }>
					{ __( 'Pause', 'vocalstack' ) }
				</Button>
			) : (
				<Button variant="secondary" size="compact" onClick={ () => act( 'resume' ) } isBusy={ busy === 'resume' } disabled={ Boolean( busy ) }>
					{ __( 'Resume', 'vocalstack' ) }
				</Button>
			) }
			<Button variant="secondary" size="compact" isDestructive onClick={ () => act( 'stop' ) } isBusy={ busy === 'stop' } disabled={ Boolean( busy ) }>
				{ __( 'Stop', 'vocalstack' ) }
			</Button>
			<ErrorNotice error={ error } />
		</div>
	);
}

export default function TranscriptionDetail( { id } ) {
	const languages = useLanguages();
	const links = useLinks();
	const [ t, setT ] = useState( null );
	const [ error, setError ] = useState( '' );
	const [ notice, setNotice ] = useState( '' );
	const [ lang, setLang ] = useState( '' );
	const [ busy, setBusy ] = useState( '' );
	const [ purging, setPurging ] = useState( false );
	const [ correcting, setCorrecting ] = useState( false );

	const load = useCallback( async () => {
		try {
			const fresh = await vs( `transcriptions/${ seg( id ) }` );
			setT( fresh );
		} catch ( e ) {
			// The site's key reads one workspace: after Settings → Change, an older transcription is not found.
			setError(
				e?.code === 'not_found'
					? __( 'This transcription is not in the workspace this site is connected to. It belongs to another workspace, or it was deleted in VocalStack. A Media Library file can be transcribed again.', 'vocalstack' )
					: errorMessage( e )
			);
		}
	}, [ id ] );

	useEffect( () => {
		setT( null );
		load();
	}, [ load ] );

	const running = t && ( RUNNING.includes( t.job?.state ) || isRecording( t ) );
	useEffect( () => {
		if ( ! running ) return;
		const timer = setInterval( load, POLL_MS );
		return () => clearInterval( timer );
	}, [ running, load ] );

	const act = async ( action, after ) => {
		setBusy( action );
		setNotice( '' );
		try {
			await vs( `transcriptions/${ seg( id ) }/${ action }`, { method: 'POST' } );
			after ? after() : await load();
		} catch ( e ) {
			setNotice( errorMessage( e ) );
		} finally {
			setBusy( '' );
		}
	};

	const retry = async () => {
		setBusy( 'retry' );
		setNotice( '' );
		try {
			await vs( `transcriptions/${ seg( t.id ) }/job/retry`, { method: 'POST' } );
			await load();
		} catch ( e ) {
			setNotice( errorMessage( e ) );
		} finally {
			setBusy( '' );
		}
	};

	const back = <BackLink to="/transcriptions">{ __( 'Transcriptions', 'vocalstack' ) }</BackLink>;

	if ( error ) {
		return (
			<div className="vsa-screen">
				{ back }
				<ErrorNotice error={ error } />
			</div>
		);
	}
	if ( ! t ) return <Spinner />;

	const row = txRow( t );
	const status = statusOf( t );
	const source = t.job?.source;
	const meta = [ sourceLineOf( t ), source?.format, source?.bytes ? bytes( source.bytes ) : null ].filter( Boolean ).join( ' · ' );
	const length = t.live ? ( t.durationS ? clock( t.durationS ) : null ) : jobLength( t.job ) ? clock( jobLength( t.job ) ) : null;
	const archived = t.lifecycle === 'archived';
	const failed = t.job?.state === 'failed';
	const live = t.live && [ 'live', 'paused' ].includes( t.state ) ? t : null;
	// A live transcription has nothing to show before it starts.
	const recorded = ! t.live || ( Boolean( t.state ) && t.state !== 'idle' );
	const translatable = [ { value: '', label: __( 'Original', 'vocalstack' ) }, ...languageOptions( languages.filter( ( l ) => l.translation ), { auto: false } ) ];
	const link = links[ t.id ];

	const rename = async ( name ) => {
		const fresh = await vs( `transcriptions/${ seg( id ) }`, { method: 'PATCH', data: { name } } );
		setT( fresh );
	};

	const tabs = [
		{ name: 'transcript', title: __( 'Transcript', 'vocalstack' ) },
		{ name: 'summary', title: __( 'Summary', 'vocalstack' ) },
		{ name: 'details', title: __( 'Details', 'vocalstack' ) },
		{ name: 'voices', title: __( 'Voices', 'vocalstack' ) },
		{ name: 'share', title: __( 'Share', 'vocalstack' ) },
		{ name: 'widget', title: __( 'Widget', 'vocalstack' ) },
		{ name: 'export', title: __( 'Export', 'vocalstack' ) },
		{ name: 'settings', title: __( 'Settings', 'vocalstack' ) },
	];

	return (
		<div className="vsa-screen vsa-detail">
			<PageHeader
				back={ back }
				title={
					<span className="vsa-detail__title">
						<RowIcon kind={ row.icon } />
						<Title value={ row.title } onSave={ rename } />
						{ row.api && <ApiBadge /> }
						{ status && <Chip tone={ status.key === 'failed' ? 'error' : 'info' }>{ status.label }</Chip> }
						{ archived && <Chip tone="warning">{ __( 'Archived', 'vocalstack' ) }</Chip> }
					</span>
				}
				subtitle={
					<span className="vsa-detail__meta">
						<span>{ meta }</span>
						{ length && <span>{ length }</span> }
						<LangLabel code={ t.settings?.spokenLanguage } />
						{ link && (
							<a href={ link.editUrl }>
								{ __( 'Open in Media Library', 'vocalstack' ) }
							</a>
						) }
					</span>
				}
				actions={
					archived ? (
						<>
							<Button variant="secondary" onClick={ () => act( 'restore' ) } isBusy={ busy === 'restore' } disabled={ Boolean( busy ) }>
								{ __( 'Restore', 'vocalstack' ) }
							</Button>
							<Button variant="secondary" isDestructive onClick={ () => setPurging( true ) } disabled={ Boolean( busy ) }>
								{ __( 'Delete permanently', 'vocalstack' ) }
							</Button>
						</>
					) : (
						<Button
							variant="secondary"
							onClick={ () => act( 'archive', () => navigate( '/transcriptions' ) ) }
							isBusy={ busy === 'archive' }
							disabled={ Boolean( busy ) || Boolean( live ) }
							title={ live ? __( 'Stop the live transcription before archiving.', 'vocalstack' ) : undefined }
						>
							{ __( 'Archive', 'vocalstack' ) }
						</Button>
					)
				}
			/>

			<ErrorNotice error={ notice } onRemove={ () => setNotice( '' ) } />

			<TranscriptionTags transcription={ t } onChange={ load } />

			{ failed && (
				<Notice status="error" isDismissible={ false }>
					<p>{ t.job.error || __( 'The transcription failed.', 'vocalstack' ) }</p>
					{ t.job.errorCode !== 'stopped' && (
						<Button variant="secondary" onClick={ retry } isBusy={ busy === 'retry' } disabled={ Boolean( busy ) }>
							{ __( 'Retry', 'vocalstack' ) }
						</Button>
					) }
				</Notice>
			) }

			{ status?.pct !== undefined && (
				<div className="vsa-progress">
					<progress max="100" value={ status.pct } />
					<span>{ status.label }</span>
				</div>
			) }

			{ live && <LiveControls transcriptionId={ t.id } state={ t.state } onChange={ load } /> }

			<TabPanel className="vsa-tabs" tabs={ tabs }>
				{ ( tab ) => (
					<div className="vsa-tab">
						{ tab.name === 'transcript' &&
							( recorded ? (
								<>
									<div className="vsa-toolbar">
										{ ! correcting && <SelectControl label={ __( 'Language', 'vocalstack' ) } value={ lang } options={ translatable } onChange={ setLang } __nextHasNoMarginBottom /> }
										{ ! running && ! archived && (
											<Button variant={ correcting ? 'primary' : 'secondary' } onClick={ () => setCorrecting( ! correcting ) }>
												{ correcting ? __( 'Done correcting', 'vocalstack' ) : __( 'Correct the transcript', 'vocalstack' ) }
											</Button>
										) }
									</div>
									{ correcting ? (
										<Corrections transcriptionId={ t.id } attachmentId={ link?.attachmentId } playable={ ! failed && ( t.job?.hasAudio ?? true ) } />
									) : (
										<TranscriptView transcriptionId={ t.id } lang={ lang || undefined } playable={ ! failed && ( t.job?.hasAudio ?? true ) } />
									) }
								</>
							) : (
								<p className="vsa-muted">{ __( 'Nothing recorded yet.', 'vocalstack' ) }</p>
							) ) }
						{ tab.name === 'summary' && ( recorded ? <Summary transcriptionId={ t.id } /> : <p className="vsa-muted">{ __( 'Nothing recorded yet.', 'vocalstack' ) }</p> ) }
						{ tab.name === 'voices' &&
						( recorded && ! running ? <VoiceTracks transcriptionId={ t.id } /> : <p className="vsa-muted">{ __( 'Spoken translations can be rendered once the transcription has finished.', 'vocalstack' ) }</p> ) }
					{ tab.name === 'share' && <ShareLinks parent="transcriptions" id={ t.id } /> }
						{ tab.name === 'widget' &&
							( recorded ? (
								<TranscriptionWidget transcriptionId={ t.id } attachmentId={ link?.attachmentId } video={ hasPicture( t, Boolean( link?.attachmentId ) && isVideo( t.job?.source ) ) } />
							) : (
								<p className="vsa-muted">{ __( 'Nothing recorded yet.', 'vocalstack' ) }</p>
							) ) }
						{ tab.name === 'export' &&
							( recorded ? (
								<>
									<p className="vsa-muted">
										{ RUNNING.includes( t.job?.state ) ? __( 'The transcription is still running: an export now holds what is done so far.', 'vocalstack' ) : __( 'Download the transcript.', 'vocalstack' ) }
									</p>
									<Exports transcriptionId={ t.id } name={ t.name } languages={ translatable } />
								</>
							) : (
								<p className="vsa-muted">{ __( 'Nothing recorded yet.', 'vocalstack' ) }</p>
							) ) }
						{ tab.name === 'details' && <TranscriptionMetadata transcription={ t } onSaved={ setT } /> }
						{ tab.name === 'settings' && <SettingsForm transcription={ t } onSaved={ setT } /> }
					</div>
				) }
			</TabPanel>

			{ purging && (
				<PurgeModal
					what={ row.title }
					onClose={ () => setPurging( false ) }
					onConfirm={ async () => {
						await vs( `transcriptions/${ seg( id ) }/purge`, { method: 'POST' } );
						navigate( '/transcriptions' );
					} }
				/>
			) }
		</div>
	);
}
