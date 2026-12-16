/**
 * Support: write to VocalStack support and read the answers without leaving
 * WordPress. The requests are the workspace's, as the site's key sees them:
 * those opened through the API (this site and other apps on the key).
 *
 * #/support lists them, #/support/new writes one, #/support/<id> opens one.
 */
import { Button, CheckboxControl, Spinner, TextareaControl, TextControl } from '@wordpress/components';
import { useCallback, useEffect, useState } from '@wordpress/element';
import { __, _n, sprintf } from '@wordpress/i18n';
import { arrowLeft, plus } from '@wordpress/icons';
import { errorMessage, seg, vs, wp } from '../lib/api';
import config from '../lib/config';
import { when, whenLong } from '../lib/format';
import { navigate } from '../lib/router';
import { Chevron, Chip, ErrorNotice, PageHeader } from '../components/ui';

const MAX_MESSAGE = 4000;
/** An open request is read again this often, for support's answer. */
const POLL_MS = 30000;

const STATUS = {
	open: () => ( { tone: 'warning', label: __( 'Waiting for support', 'vocalstack' ) } ),
	waiting: () => ( { tone: 'live', label: __( 'Answered', 'vocalstack' ) } ),
	closed: () => ( { tone: 'neutral', label: __( 'Closed', 'vocalstack' ) } ),
};

const statusOf = ( ticket ) => ( STATUS[ ticket?.status ] ?? STATUS.open )();

/** Where a request was written, for support: this plugin and its version. */
function origin() {
	return {
		source: 'wordpress',
		...( config.pluginVersion ? { version: String( config.pluginVersion ).slice( 0, 64 ) } : {} ),
		browser: String( window.navigator?.userAgent ?? '' ).slice( 0, 64 ),
		lang: String( document.documentElement.lang || '' ).slice( 0, 64 ),
	};
}

export default function SupportScreen( { id = '' } ) {
	if ( id === 'new' ) return <NewRequest />;
	if ( id ) return <Thread key={ id } id={ id } />;
	return <Requests />;
}

function Requests() {
	const [ tickets, setTickets ] = useState( null );
	const [ error, setError ] = useState( '' );
	useEffect( () => {
		vs( 'support/tickets' ).then(
			( r ) => setTickets( r?.tickets ?? [] ),
			( e ) => {
				setTickets( [] );
				setError( errorMessage( e ) );
			}
		);
	}, [] );
	return (
		<div className="vsa-screen vsa-support">
			<PageHeader
				title={ __( 'Support', 'vocalstack' ) }
				subtitle={ __( 'Questions about transcriptions, billing or this plugin go to the VocalStack team. Answers appear here and by email.', 'vocalstack' ) }
				actions={
					<>
						<CopyDetails />
						<Button variant="primary" icon={ plus } onClick={ () => navigate( '/support/new' ) }>
							{ __( 'New request', 'vocalstack' ) }
						</Button>
					</>
				}
			/>
			<ErrorNotice error={ error } />
			{ tickets === null && <Spinner /> }
			{ tickets?.length === 0 && ! error && <p className="vsa-muted">{ __( 'No requests yet.', 'vocalstack' ) }</p> }
			{ tickets?.length > 0 && (
				<ul className="vsa-list">
					{ tickets.map( ( t ) => {
						const status = statusOf( t );
						const open = () => navigate( `/support/${ t.id }` );
						return (
							<li key={ t.id } className={ `vsa-row${ t.unread ? ' is-unread' : '' }` }>
								<div className="vsa-row__main" role="button" tabIndex={ 0 } onClick={ open } onKeyDown={ ( e ) => ( e.key === 'Enter' || e.key === ' ' ) && ( e.preventDefault(), open() ) } aria-label={ t.subject }>
									<div className="vsa-row__text">
										<div className="vsa-row__title">
											<span className="vsa-row__name">{ t.subject || sprintf( /* translators: %d: request number */ __( 'Request #%d', 'vocalstack' ), t.number ) }</span>
											{ t.unread && <Chip tone="live">{ __( 'New answer', 'vocalstack' ) }</Chip> }
										</div>
										<div className="vsa-row__sub">
											{ t.lastMessage?.preview ? `${ t.lastMessage.author === 'support' ? __( 'Support:', 'vocalstack' ) + ' ' : '' }${ t.lastMessage.preview }` : '' }
										</div>
									</div>
									<span className="vsa-row__chips">
										<Chip tone={ status.tone }>{ status.label }</Chip>
										<span className="vsa-muted">{ when( t.updatedAt ) }</span>
									</span>
									<Chevron />
								</div>
							</li>
						);
					} ) }
				</ul>
			) }
		</div>
	);
}

function Back() {
	return (
		<Button variant="link" icon={ arrowLeft } onClick={ () => navigate( '/support' ) }>
			{ __( 'Support', 'vocalstack' ) }
		</Button>
	);
}

/** Copies this site's details, for an email or a forum post. */
function CopyDetails() {
	const [ state, setState ] = useState( '' );
	const copy = async () => {
		setState( 'busy' );
		try {
			const r = await wp( 'diagnostics' );
			await window.navigator.clipboard.writeText( String( r?.text ?? '' ) );
			setState( 'done' );
		} catch {
			setState( 'failed' );
		}
	};
	let label = __( 'Copy site details', 'vocalstack' );
	if ( state === 'done' ) label = __( 'Copied', 'vocalstack' );
	if ( state === 'failed' ) label = __( 'Could not copy', 'vocalstack' );
	return (
		<Button variant="secondary" onClick={ copy } isBusy={ state === 'busy' } disabled={ state === 'busy' }>
			{ label }
		</Button>
	);
}

function NewRequest() {
	const [ subject, setSubject ] = useState( '' );
	const [ message, setMessage ] = useState( '' );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	// This site's details (versions, settings, file states, recent failures;
	// never the key), attached below the message unless unticked.
	const [ details, setDetails ] = useState( '' );
	const [ attach, setAttach ] = useState( true );
	const [ shown, setShown ] = useState( false );
	useEffect( () => {
		wp( 'diagnostics' ).then(
			( r ) => setDetails( String( r?.text ?? '' ) ),
			() => setDetails( '' )
		);
	}, [] );
	const attached = attach && details ? `\n\n${ details }` : '';
	const room = MAX_MESSAGE - attached.length;
	const send = async () => {
		setBusy( true );
		setError( '' );
		try {
			const t = await vs( 'support/tickets', {
				method: 'POST',
				idempotent: true,
				data: { message: message.trim().slice( 0, room ) + attached, ...( subject.trim() ? { subject: subject.trim().replace( /\s+/g, ' ' ).slice( 0, 150 ) } : {} ), ...origin() },
			} );
			navigate( `/support/${ t.id }` );
		} catch ( e ) {
			setError( errorMessage( e ) );
			setBusy( false );
		}
	};
	return (
		<div className="vsa-screen vsa-support">
			<PageHeader back={ <Back /> } title={ __( 'New request', 'vocalstack' ) } />
			<div className="vsa-form vsa-narrow">
				<TextControl label={ __( 'Subject', 'vocalstack' ) } value={ subject } onChange={ setSubject } maxLength={ 150 } __nextHasNoMarginBottom />
				<TextareaControl
					label={ __( 'How can we help?', 'vocalstack' ) }
					value={ message }
					onChange={ setMessage }
					rows={ 8 }
					maxLength={ room }
					help={ __( 'Name the transcription or page it is about, if there is one. Support sees that this came from WordPress, and from which plugin version.', 'vocalstack' ) }
					__nextHasNoMarginBottom
				/>
				{ details && (
					<div className="vsa-support__details">
						<CheckboxControl
							label={ __( 'Include this site’s details', 'vocalstack' ) }
							help={ __( 'Plugin, WordPress and PHP versions, the plugin’s settings, how many files are in each state and recent failures, so support can answer sooner. Never your API key.', 'vocalstack' ) }
							checked={ attach }
							onChange={ setAttach }
							__nextHasNoMarginBottom
						/>
						<Button variant="link" onClick={ () => setShown( ! shown ) } aria-expanded={ shown }>
							{ shown ? __( 'Hide what is sent', 'vocalstack' ) : __( 'See what is sent', 'vocalstack' ) }
						</Button>
						{ shown && <pre className="vsa-support__details-text">{ details }</pre> }
					</div>
				) }
				<ErrorNotice error={ error } />
				<div>
					<Button variant="primary" onClick={ send } isBusy={ busy } disabled={ busy || ! message.trim() }>
						{ __( 'Send', 'vocalstack' ) }
					</Button>
				</div>
			</div>
		</div>
	);
}

function Thread( { id } ) {
	const [ thread, setThread ] = useState( null );
	const [ reply, setReply ] = useState( '' );
	const [ busy, setBusy ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const load = useCallback(
		() =>
			vs( `support/tickets/${ seg( id ) }` ).then(
				( r ) => setThread( r ),
				( e ) => setError( errorMessage( e ) )
			),
		[ id ]
	);
	useEffect( () => {
		load();
		const timer = setInterval( () => document.visibilityState === 'visible' && load(), POLL_MS );
		return () => clearInterval( timer );
	}, [ load ] );

	const act = async ( what, request ) => {
		setBusy( what );
		setError( '' );
		try {
			await request();
			await load();
			return true;
		} catch ( e ) {
			setError( errorMessage( e ) );
			return false;
		} finally {
			setBusy( '' );
		}
	};
	const send = async () => {
		if ( await act( 'reply', () => vs( `support/tickets/${ seg( id ) }/messages`, { method: 'POST', idempotent: true, data: { message: reply.trim() } } ) ) ) {
			setReply( '' );
		}
	};

	if ( ! thread ) {
		return (
			<div className="vsa-screen vsa-support">
				<PageHeader back={ <Back /> } title={ __( 'Support', 'vocalstack' ) } />
				{ error ? <ErrorNotice error={ error } /> : <Spinner /> }
			</div>
		);
	}
	const t = thread.ticket ?? {};
	const status = statusOf( t );
	const closed = t.status === 'closed';
	return (
		<div className="vsa-screen vsa-support">
			<PageHeader
				back={ <Back /> }
				title={ t.subject || sprintf( /* translators: %d: request number */ __( 'Request #%d', 'vocalstack' ), t.number ) }
				subtitle={
					<>
						<Chip tone={ status.tone }>{ status.label }</Chip>{ ' ' }
						{ /* translators: 1: request number, 2: number of messages */ sprintf( _n( '#%1$d · %2$d message', '#%1$d · %2$d messages', t.messageCount ?? 0, 'vocalstack' ), t.number, t.messageCount ?? 0 ) }
					</>
				}
				actions={
					! closed && (
						<Button variant="tertiary" onClick={ () => act( 'close', () => vs( `support/tickets/${ seg( id ) }/close`, { method: 'POST' } ) ) } isBusy={ busy === 'close' } disabled={ Boolean( busy ) }>
							{ __( 'Close request', 'vocalstack' ) }
						</Button>
					)
				}
			/>
			<ol className="vsa-thread">
				{ ( thread.messages ?? [] ).map( ( m ) => (
					<li key={ m.id } className={ `vsa-thread__message is-${ m.author }` }>
						<div className="vsa-thread__meta">
							<strong>{ m.author === 'support' ? sprintf( /* translators: %s: support person's name */ __( '%s, VocalStack support', 'vocalstack' ), m.authorName ) : m.authorName }</strong>{ ' ' }
							<span className="vsa-muted" title={ whenLong( m.createdAt ) }>{ when( m.createdAt ) }</span>
						</div>
						<div className="vsa-thread__text">
							{ String( m.text ?? '' )
								.split( /\n{2,}/ )
								.map( ( p, i ) => (
									<p key={ i }>{ p }</p>
								) ) }
						</div>
						{ m.attachments?.length > 0 && (
							<p className="vsa-muted">
								{ /* translators: %s: file names */ sprintf( __( 'Attached: %s (open it in the VocalStack dashboard)', 'vocalstack' ), m.attachments.map( ( a ) => a.filename || __( 'a file', 'vocalstack' ) ).join( ', ' ) ) }
							</p>
						) }
					</li>
				) ) }
			</ol>
			<div className="vsa-form vsa-narrow">
				<TextareaControl
					label={ closed ? __( 'Write again to reopen this request', 'vocalstack' ) : __( 'Reply', 'vocalstack' ) }
					value={ reply }
					onChange={ setReply }
					rows={ 5 }
					maxLength={ MAX_MESSAGE }
					__nextHasNoMarginBottom
				/>
				<ErrorNotice error={ error } />
				<div>
					<Button variant="primary" onClick={ send } isBusy={ busy === 'reply' } disabled={ Boolean( busy ) || ! reply.trim() }>
						{ __( 'Send', 'vocalstack' ) }
					</Button>
				</div>
			</div>
		</div>
	);
}
