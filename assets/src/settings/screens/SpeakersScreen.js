/**
 * Speakers: the people the workspace saved. VocalStack recognises a saved
 * speaker in later transcriptions and names their lines; with their consent it
 * can also speak translations in their own voice. Here they are renamed, put
 * away (archived), brought back or deleted. Saving someone, and cloning their
 * voice, happen in VocalStack, where consent is asked.
 *
 * #/speakers lists them; #/speakers/archived lists the archived ones.
 */
import { Button, Modal, Spinner, TextControl } from '@wordpress/components';
import { useCallback, useEffect, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { errorMessage, seg, vs } from '../lib/api';
import { dashboardUrl } from '../lib/config';
import { when } from '../lib/format';
import { navigate } from '../lib/router';
import { Chip, ErrorNotice, PageHeader, PurgeModal } from '../components/ui';

/** What VocalStack holds of a speaker's voice, in words. */
function voiceOf( speaker ) {
	const voice = speaker.voice;
	if ( ! voice ) return { tone: 'neutral', label: __( 'Recognised by voice', 'vocalstack' ) };
	if ( voice.enabled === false ) return { tone: 'neutral', label: __( 'Cloned voice off', 'vocalstack' ) };
	if ( speaker.consent !== 'granted' ) return { tone: 'neutral', label: __( 'Voice waits for their consent', 'vocalstack' ) };
	if ( voice.state !== 'ready' ) return { tone: 'warning', label: __( 'Cloning voice…', 'vocalstack' ) };
	return { tone: 'live', label: __( 'Speaks translations in their voice', 'vocalstack' ) };
}

export default function SpeakersScreen( { view = '' } ) {
	const archived = view === 'archived';
	const [ speakers, setSpeakers ] = useState( null );
	const [ error, setError ] = useState( '' );
	const [ renaming, setRenaming ] = useState( null );
	const [ deleting, setDeleting ] = useState( null );
	const [ busy, setBusy ] = useState( '' );

	const load = useCallback(
		() =>
			vs( 'speakers', { query: archived ? { lifecycle: 'archived' } : {} } ).then(
				( r ) => setSpeakers( ( r?.speakers ?? r?.items ?? ( Array.isArray( r ) ? r : [] ) ).filter( ( s ) => ! s.draft ) ),
				( e ) => {
					setSpeakers( [] );
					setError( errorMessage( e ) );
				}
			),
		[ archived ]
	);
	useEffect( () => {
		setSpeakers( null );
		load();
	}, [ load ] );

	const act = async ( key, request ) => {
		setBusy( key );
		setError( '' );
		try {
			await request();
			await load();
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( '' );
		}
	};

	return (
		<div className="vsa-screen vsa-speakers">
			<PageHeader
				title={ archived ? __( 'Archived speakers', 'vocalstack' ) : __( 'Speakers', 'vocalstack' ) }
				subtitle={ __( 'People you saved in VocalStack. Their lines are named in new transcriptions, and with their consent translations can be spoken in their own voice.', 'vocalstack' ) }
				actions={
					<>
						<Button variant="secondary" onClick={ () => navigate( archived ? '/speakers' : '/speakers/archived' ) }>
							{ archived ? __( 'Saved speakers', 'vocalstack' ) : __( 'Archived', 'vocalstack' ) }
						</Button>
						<Button variant="tertiary" href={ `${ dashboardUrl }/speakers` } target="_blank" rel="noopener noreferrer">
							{ __( 'Save someone in VocalStack', 'vocalstack' ) }
						</Button>
					</>
				}
			/>
			<ErrorNotice error={ error } />
			{ speakers === null && <Spinner /> }
			{ speakers?.length === 0 && ! error && (
				<p className="vsa-muted">
					{ archived
						? __( 'No archived speakers.', 'vocalstack' )
						: __( 'No saved speakers yet. Open a transcription in VocalStack and save a speaker from it; this site’s new transcriptions then name them.', 'vocalstack' ) }
				</p>
			) }
			{ speakers?.length > 0 && (
				<ul className="vsa-list">
					{ speakers.map( ( s ) => {
						const voice = voiceOf( s );
						return (
							<li key={ s.id } className="vsa-row">
								<div className="vsa-row__main is-static">
									<span className="vsa-speaker-dot" style={ s.color ? { background: s.color } : undefined } aria-hidden="true" />
									<div className="vsa-row__text">
										<div className="vsa-row__title">
											<span className="vsa-row__name">{ s.name }</span>
											<Chip tone={ voice.tone }>{ voice.label }</Chip>
										</div>
										<div className="vsa-row__sub vsa-muted">
											{ /* translators: %s: date */ sprintf( __( 'Saved %s', 'vocalstack' ), when( s.createdAt ) ) }
										</div>
									</div>
									<span className="vsa-row__actions">
										{ archived ? (
											<>
												<Button variant="secondary" size="compact" isBusy={ busy === `restore:${ s.id }` } disabled={ Boolean( busy ) } onClick={ () => act( `restore:${ s.id }`, () => vs( `speakers/${ seg( s.id ) }/restore`, { method: 'POST' } ) ) }>
													{ __( 'Restore', 'vocalstack' ) }
												</Button>
												<Button variant="tertiary" size="compact" isDestructive disabled={ Boolean( busy ) } onClick={ () => setDeleting( s ) }>
													{ __( 'Delete', 'vocalstack' ) }
												</Button>
											</>
										) : (
											<>
												<Button variant="secondary" size="compact" disabled={ Boolean( busy ) } onClick={ () => setRenaming( s ) }>
													{ __( 'Rename', 'vocalstack' ) }
												</Button>
												<Button variant="tertiary" size="compact" isBusy={ busy === `archive:${ s.id }` } disabled={ Boolean( busy ) } onClick={ () => act( `archive:${ s.id }`, () => vs( `speakers/${ seg( s.id ) }/archive`, { method: 'POST' } ) ) }>
													{ __( 'Archive', 'vocalstack' ) }
												</Button>
											</>
										) }
									</span>
								</div>
							</li>
						);
					} ) }
				</ul>
			) }
			{ archived && speakers?.length > 0 && <p className="vsa-muted">{ __( 'An archived speaker is no longer recognised, and lines they named are back to plain labels. Restoring brings that back.', 'vocalstack' ) }</p> }
			{ renaming && (
				<Rename
					speaker={ renaming }
					onClose={ () => setRenaming( null ) }
					onSaved={ () => {
						setRenaming( null );
						load();
					} }
				/>
			) }
			{ deleting && (
				<PurgeModal
					what={ deleting.name }
					body={ /* translators: %s: speaker name */ sprintf( __( 'This permanently deletes “%s” from your VocalStack account: their voice fingerprint, their recorded sample and their cloned voice. Transcriptions keep the names already shown. It can’t be undone.', 'vocalstack' ), deleting.name ) }
					onClose={ () => setDeleting( null ) }
					onConfirm={ async () => {
						await vs( `speakers/${ seg( deleting.id ) }`, { method: 'DELETE' } ).catch( ( e ) => {
							throw new Error( errorMessage( e ) );
						} );
						await load();
					} }
				/>
			) }
		</div>
	);
}

function Rename( { speaker, onClose, onSaved } ) {
	const [ name, setName ] = useState( speaker.name ?? '' );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	const save = async () => {
		setBusy( true );
		setError( '' );
		try {
			await vs( `speakers/${ seg( speaker.id ) }`, { method: 'PATCH', data: { name: name.trim() } } );
			onSaved();
		} catch ( e ) {
			setError( errorMessage( e ) );
			setBusy( false );
		}
	};
	return (
		<Modal title={ __( 'Rename speaker', 'vocalstack' ) } onRequestClose={ onClose } className="vsa-modal" size="small">
			<TextControl label={ __( 'Name', 'vocalstack' ) } value={ name } onChange={ setName } maxLength={ 80 } help={ __( 'Their lines are named this way in every transcription they are recognised in.', 'vocalstack' ) } __nextHasNoMarginBottom />
			<ErrorNotice error={ error } />
			<div className="vsa-modal-actions">
				<Button variant="tertiary" onClick={ onClose }>
					{ __( 'Cancel', 'vocalstack' ) }
				</Button>
				<Button variant="primary" onClick={ save } isBusy={ busy } disabled={ busy || ! name.trim() || name.trim() === speaker.name }>
					{ __( 'Save', 'vocalstack' ) }
				</Button>
			</div>
		</Modal>
	);
}
