/**
 * Every audio and video file in the Media Library with its transcript state:
 * transcribe or stop from the list, filter by state, search, page through.
 * Select several to transcribe, stop, edit or download them together.
 */
import apiFetch from '@wordpress/api-fetch';
import { Button, Card, CardBody, ExternalLink, Modal, Notice, SearchControl, Spinner, TextControl, TextareaControl } from '@wordpress/components';
import { pause, play } from '@wordpress/icons';
import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { __, _n, sprintf } from '@wordpress/i18n';
import { addQueryArgs } from '@wordpress/url';
import { errorMessage } from './lib/api';
import { dashboardUrl } from './lib/config';
import { ErrorNotice } from './components/ui';
import { PENDING, queueNote, runEach, stopTargets, transcribeTargets, transcriptsText } from './lib/bulk';
const PER_PAGE = 20;
const POLL_MS = 3000;

const FILTERS = [
	[ 'all', __( 'All', 'vocalstack' ) ],
	[ 'none', __( 'Not transcribed', 'vocalstack' ) ],
	[ 'pending', __( 'In progress', 'vocalstack' ) ],
	[ 'done', __( 'Transcribed', 'vocalstack' ) ],
	[ 'failed', __( 'Failed', 'vocalstack' ) ],
];

let languageNames;
try {
	languageNames = new Intl.DisplayNames( [ document.documentElement.lang || 'en' ], { type: 'language' } );
} catch {
	languageNames = null;
}

const languageName = ( code ) => {
	try {
		return languageNames?.of( code ) ?? code;
	} catch {
		return code;
	}
};

/** "English, Spanish (auto detect)": every detected language, most spoken first. */
function Languages( { row } ) {
	if ( ! row.languages?.length ) return '—';
	const names = row.languages.map( languageName ).join( ', ' );
	return row.autoLanguage ? `${ names } ${ __( '(auto detect)', 'vocalstack' ) }` : names;
}

function Status( { row } ) {
	if ( PENDING.includes( row.state ) ) {
		const pct = Math.round( row.progress?.pct ?? 0 );
		return (
			<span className="vocalstack-media__status is-pending">
				<progress max="100" value={ pct } /> { `${ pct }%` }
			</span>
		);
	}
	if ( row.state === 'done' ) {
		return (
			<span className="vocalstack-media__status is-done">
				{ sprintf( /* translators: %s: number of words */ _n( '%s word', '%s words', row.words, 'vocalstack' ), row.words.toLocaleString() ) }
			</span>
		);
	}
	if ( row.state === 'failed' ) {
		return (
			<span className="vocalstack-media__status is-failed" title={ row.error ?? '' }>
				{ __( 'Failed', 'vocalstack' ) }
			</span>
		);
	}
	return <span className="vocalstack-media__status">{ __( 'Not transcribed', 'vocalstack' ) }</span>;
}

export default function MediaTab() {
	const [ rows, setRows ] = useState( null );
	const [ total, setTotal ] = useState( 0 );
	const [ pages, setPages ] = useState( 1 );
	const [ page, setPage ] = useState( 1 );
	const [ status, setStatus ] = useState( 'all' );
	const [ search, setSearch ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const [ busy, setBusy ] = useState( {} );
	const searchTimer = useRef();
	const [ query, setQuery ] = useState( '' );
	const [ selected, setSelected ] = useState( () => new Set() );
	// What a bulk action did: { status, text, items: [ 'file: error' ], premium }.
	const [ report, setReport ] = useState( null );
	const [ bulkBusy, setBulkBusy ] = useState( '' );
	const [ askAgain, setAskAgain ] = useState( null );
	const [ editing, setEditing ] = useState( false );

	// A selection is of the rows on screen: another page, filter or search starts over.
	useEffect( () => setSelected( new Set() ), [ page, status, query ] );

	// One audio element for the whole table: playing a row stops the one before.
	const audio = useRef( null );
	const [ playing, setPlaying ] = useState( null );
	useEffect( () => {
		const el = new window.Audio();
		el.preload = 'none';
		const stopped = () => setPlaying( null );
		el.addEventListener( 'ended', stopped );
		el.addEventListener( 'pause', stopped );
		el.addEventListener( 'error', stopped );
		audio.current = el;
		return () => {
			el.pause();
			el.removeAttribute( 'src' );
		};
	}, [] );

	const toggle = async ( row ) => {
		const el = audio.current;
		if ( playing === row.id ) {
			el.pause();
			return;
		}
		el.pause();
		if ( el.dataset.id !== String( row.id ) ) {
			el.src = row.url;
			el.dataset.id = String( row.id );
		}
		try {
			await el.play();
			setPlaying( row.id );
		} catch ( e ) {
			setError( errorMessage( e ) ? `${ row.title }: ${ errorMessage( e ) }` : row.title );
		}
	};

	const load = useCallback( async () => {
		try {
			const response = await apiFetch( {
				path: addQueryArgs( '/vocalstack/v1/media', { page, per_page: PER_PAGE, status, search: query } ),
				parse: false,
			} );
			setRows( await response.json() );
			setTotal( Number( response.headers.get( 'X-WP-Total' ) ?? 0 ) );
			setPages( Math.max( 1, Number( response.headers.get( 'X-WP-TotalPages' ) ?? 1 ) ) );
		} catch ( e ) {
			setError( e.message ?? __( 'Could not load the media.', 'vocalstack' ) );
		}
	}, [ page, status, query ] );

	useEffect( () => {
		load();
	}, [ load ] );

	// Follow running jobs: each check also moves the job on server side.
	const pendingIds = ( rows ?? [] ).filter( ( r ) => PENDING.includes( r.state ) ).map( ( r ) => r.id );
	const pendingKey = pendingIds.join( ',' );
	useEffect( () => {
		if ( ! pendingKey ) return;
		const timer = setInterval( async () => {
			const updates = await Promise.all(
				pendingKey.split( ',' ).map( ( id ) => apiFetch( { path: `/vocalstack/v1/media/${ id }` } ).catch( () => null ) )
			);
			setRows( ( current ) =>
				current?.map( ( r ) => {
					const u = updates.find( ( x ) => x?.id === r.id );
					if ( ! u ) return r;
					const words = u.transcript ? u.transcript.split( /\s+/ ).filter( Boolean ).length : r.words;
					// Languages and speakers arrive with the transcript: reload the row's list data then.
					return { ...r, state: u.state, progress: u.progress, error: u.error, words, ...( u.state === 'done' && r.state !== 'done' ? { stale: true } : {} ) };
				} )
			);
		}, POLL_MS );
		return () => clearInterval( timer );
	}, [ pendingKey ] );

	const anyStale = ( rows ?? [] ).some( ( r ) => r.stale );
	useEffect( () => {
		if ( anyStale ) load();
	}, [ anyStale, load ] );

	const act = async ( row, action ) => {
		if (
			action === 'transcribe' &&
			row.state === 'done' &&
			// eslint-disable-next-line no-alert
			! window.confirm( __( 'Transcribe again? This replaces the current transcript and is billed to your VocalStack account.', 'vocalstack' ) )
		) {
			return;
		}
		setError( '' );
		try {
			await post( row, action );
		} catch ( e ) {
			setError( errorMessage( e ) ? `${ row.title }: ${ errorMessage( e ) }` : row.title );
		}
	};

	/**
	 * Start or stop one file, and show its new state. Throws what the request threw.
	 *
	 * @param {Object} row    The row.
	 * @param {string} action 'transcribe' or 'stop'.
	 */
	const post = async ( row, action ) => {
		setBusy( ( b ) => ( { ...b, [ row.id ]: true } ) );
		try {
			const u = await apiFetch( { path: `/vocalstack/v1/media/${ row.id }/${ action }`, method: 'POST' } );
			setRows( ( current ) => current.map( ( r ) => ( r.id === row.id ? { ...r, state: u.state, progress: u.progress, error: u.error } : r ) ) );
			return u;
		} finally {
			setBusy( ( b ) => ( { ...b, [ row.id ]: false } ) );
		}
	};

	const toggleSelected = ( id ) =>
		setSelected( ( s ) => {
			const next = new Set( s );
			if ( next.has( id ) ) next.delete( id );
			else next.add( id );
			return next;
		} );
	const allSelected = !! rows?.length && rows.every( ( r ) => selected.has( r.id ) );
	const selectAll = () => setSelected( allSelected ? new Set() : new Set( rows.map( ( r ) => r.id ) ) );
	const selectedRows = ( rows ?? [] ).filter( ( r ) => selected.has( r.id ) );

	/**
	 * Run one action over files, and say how it went.
	 *
	 * @param {string}        action 'transcribe' or 'stop'.
	 * @param {Array<Object>} items  The rows.
	 * @param {Object|null}   note   How the plan runs them (queueNote), for transcribe.
	 */
	const runBulk = async ( action, items, note = null ) => {
		setBulkBusy( action );
		setReport( null );
		setError( '' );
		const failed = [];
		let ok = 0;
		const { stoppedBy, notStarted } = await runEach( items, ( row ) => post( row, action ), {
			onDone: ( row, result, e ) => {
				if ( e ) failed.push( `${ row.title }: ${ errorMessage( e ) || __( 'failed', 'vocalstack' ) }` );
				else ok++;
			},
		} );
		const text =
			action === 'transcribe'
				? sprintf( /* translators: %d: number of files */ _n( 'Started transcribing %d file.', 'Started transcribing %d files.', ok, 'vocalstack' ), ok )
				: sprintf( /* translators: %d: number of files */ _n( 'Stopped %d file.', 'Stopped %d files.', ok, 'vocalstack' ), ok );
		const more = notStarted.length
			? [
				sprintf(
					/* translators: %d: number of files */
					_n( '%d file was not started, after the error above.', '%d files were not started, after the error above.', notStarted.length, 'vocalstack' ),
					notStarted.length
				),
			]
			: [];
		let level = 'success';
		if ( failed.length ) level = ok ? 'warning' : 'error';
		const queued = note && ok > 1 ? queueText( note, ok ) : '';
		setReport( { status: level, text: queued ? `${ text } ${ queued }` : text, items: [ ...failed, ...more ], stoppedBy: !! stoppedBy, premium: !! queued && note.upgrade } );
		setBulkBusy( '' );
		if ( failed.length ) {
			// A refused start marks the file failed on the server: show what each is now.
			load();
		} else {
			setSelected( new Set() );
		}
	};

	/**
	 * Transcribe the selected files. Several at once is a Premium feature:
	 * on Pay as you go the plugin says so instead of starting them.
	 *
	 * @param {boolean|null} again Whether files that have a transcript are transcribed again; null to ask.
	 */
	const bulkTranscribe = async ( again = null ) => {
		setAskAgain( null );
		const { start, done } = transcribeTargets( rows ?? [], selected, !! again );
		if ( again === null && done.length ) {
			setAskAgain( done.length );
			return;
		}
		if ( ! start.length ) {
			setReport( { status: 'info', text: __( 'Nothing to transcribe: the selected files are transcribing or already have a transcript.', 'vocalstack' ), items: [] } );
			return;
		}
		// How the plan runs them, from VocalStack's own numbers: said, not enforced here.
		let note = null;
		if ( start.length > 1 ) {
			setBulkBusy( 'transcribe' );
			const balance = await apiFetch( { path: '/vocalstack/v1/balance?fresh=1' } ).catch( () => null );
			note = queueNote( balance, start.length );
		}
		await runBulk( 'transcribe', start, note );
	};

	const bulkStop = () => {
		const items = stopTargets( rows ?? [], selected );
		if ( ! items.length ) {
			setReport( { status: 'info', text: __( 'None of the selected files are transcribing.', 'vocalstack' ), items: [] } );
			return;
		}
		runBulk( 'stop', items );
	};

	/** One .txt file with the selected files' transcripts. */
	const bulkDownload = async () => {
		const items = selectedRows.filter( ( r ) => r.state === 'done' );
		if ( ! items.length ) {
			setReport( { status: 'info', text: __( 'None of the selected files have a transcript yet.', 'vocalstack' ), items: [] } );
			return;
		}
		setBulkBusy( 'download' );
		setReport( null );
		const got = await Promise.all(
			items.map( ( r ) =>
				apiFetch( { path: `/vocalstack/v1/media/${ r.id }` } )
					.then( ( u ) => ( { title: r.title, transcript: u.transcript ?? '' } ) )
					.catch( () => ( { title: r.title, transcript: '' } ) )
			)
		);
		setBulkBusy( '' );
		const text = transcriptsText( got );
		const missing = got.filter( ( g ) => ! g.transcript ).map( ( g ) => g.title );
		if ( text ) {
			const url = URL.createObjectURL( new window.Blob( [ text ], { type: 'text/plain;charset=utf-8' } ) );
			const a = document.createElement( 'a' );
			a.href = url;
			a.download = got.length === 1 ? `${ got[ 0 ].title }.txt` : 'transcripts.txt';
			document.body.appendChild( a );
			a.click();
			a.remove();
			setTimeout( () => URL.revokeObjectURL( url ), 1000 );
		}
		if ( missing.length ) {
			setReport( {
				status: text ? 'warning' : 'error',
				text: __( 'These transcripts could not be read:', 'vocalstack' ),
				items: missing,
			} );
		}
	};

	const onSearch = ( value ) => {
		setSearch( value );
		clearTimeout( searchTimer.current );
		searchTimer.current = setTimeout( () => {
			setPage( 1 );
			setQuery( value );
		}, 300 );
	};

	return (
		<Card className="vocalstack-media">
			<CardBody>
				<div className="vocalstack-media__toolbar">
					<ul className="subsubsub">
						{ FILTERS.map( ( [ value, label ], i ) => (
							<li key={ value }>
								<a
									href={ `#${ value }` }
									className={ status === value ? 'current' : '' }
									aria-current={ status === value ? 'page' : undefined }
									onClick={ ( e ) => {
										e.preventDefault();
										setPage( 1 );
										setStatus( value );
									} }
								>
									{ label }
								</a>
								{ i < FILTERS.length - 1 && ' |' }
							</li>
						) ) }
					</ul>
					<SearchControl value={ search } onChange={ onSearch } label={ __( 'Search media', 'vocalstack' ) } __nextHasNoMarginBottom />
				</div>

				<ErrorNotice error={ error } onRemove={ () => setError( '' ) } />

				{ report && (
					<Notice status={ report.status } onRemove={ () => setReport( null ) } className="vocalstack-media__report">
						<p>{ report.text }</p>
						{ report.premium && (
							<p>
								{ __( 'Premium transcribes more files at once.', 'vocalstack' ) }{ ' ' }
								<ExternalLink href={ `${ dashboardUrl }/billing?open=premium` }>{ __( 'Upgrade to Premium', 'vocalstack' ) }</ExternalLink>
							</p>
						) }
						{ report.items.length > 0 && (
							<ul>
								{ report.items.map( ( item, i ) => (
									<li key={ i }>{ item }</li>
								) ) }
							</ul>
						) }
					</Notice>
				) }

				{ rows?.length > 0 && (
					// Always there, so selecting the first file does not move the table.
					<div className="vocalstack-media__bulk" role="toolbar" aria-label={ __( 'Selected files', 'vocalstack' ) }>
						<Button variant="primary" size="compact" isBusy={ bulkBusy === 'transcribe' } disabled={ !! bulkBusy || ! selected.size } onClick={ () => bulkTranscribe() }>
							{ __( 'Transcribe', 'vocalstack' ) }
						</Button>
						<Button variant="secondary" size="compact" disabled={ !! bulkBusy || ! selected.size } onClick={ () => setEditing( true ) }>
							{ __( 'Edit', 'vocalstack' ) }
						</Button>
						<Button variant="secondary" size="compact" isBusy={ bulkBusy === 'download' } disabled={ !! bulkBusy || ! selected.size } onClick={ bulkDownload }>
							{ __( 'Download transcripts', 'vocalstack' ) }
						</Button>
						<Button variant="secondary" size="compact" isDestructive isBusy={ bulkBusy === 'stop' } disabled={ !! bulkBusy || ! selected.size } onClick={ bulkStop }>
							{ __( 'Stop', 'vocalstack' ) }
						</Button>
						<Button variant="link" disabled={ !! bulkBusy || ! selected.size } onClick={ () => setSelected( new Set() ) }>
							{ __( 'Clear selection', 'vocalstack' ) }
						</Button>
						{ /* After the buttons, so they stay put as the count changes. */ }
						<span className={ selected.size ? 'vocalstack-media__count' : 'vocalstack-media__count is-empty' }>
							{ selected.size
								? sprintf( /* translators: %d: number of files */ _n( '%d selected', '%d selected', selected.size, 'vocalstack' ), selected.size )
								: __( 'Select files to act on several at once.', 'vocalstack' ) }
						</span>
					</div>
				) }

				{ askAgain !== null && (
					<Modal title={ __( 'Transcribe again?', 'vocalstack' ) } onRequestClose={ () => setAskAgain( null ) } size="small">
						<p>
							{ sprintf(
								/* translators: %d: number of files */
								_n(
									'%d of the selected files already has a transcript. Transcribing it again replaces it, and is billed to your VocalStack account.',
									'%d of the selected files already have a transcript. Transcribing them again replaces them, and is billed to your VocalStack account.',
									askAgain,
									'vocalstack'
								),
								askAgain
							) }
						</p>
						<div className="vocalstack-media__modal-actions">
							<Button variant="secondary" onClick={ () => bulkTranscribe( false ) }>
								{ __( 'Skip those', 'vocalstack' ) }
							</Button>
							<Button variant="primary" onClick={ () => bulkTranscribe( true ) }>
								{ __( 'Transcribe them again', 'vocalstack' ) }
							</Button>
						</div>
					</Modal>
				) }

				{ editing && (
					<EditFiles
						rows={ selectedRows }
						onClose={ () => setEditing( false ) }
						onSaved={ ( count ) => {
							setEditing( false );
							setReport( { status: 'success', text: sprintf( /* translators: %d: number of files */ _n( 'Saved %d file.', 'Saved %d files.', count, 'vocalstack' ), count ), items: [] } );
							load();
						} }
					/>
				) }

				{ rows === null ? (
					<Spinner />
				) : (
					<table className="widefat striped vocalstack-media__table">
						<thead>
							<tr>
								<td className="manage-column check-column">
									<input
										type="checkbox"
										checked={ allSelected }
										disabled={ ! rows.length }
										onChange={ selectAll }
										aria-label={ __( 'Select all', 'vocalstack' ) }
									/>
								</td>
								<th className="vocalstack-media__play-head">
									<span className="screen-reader-text">{ __( 'Play', 'vocalstack' ) }</span>
								</th>
								<th>{ __( 'File', 'vocalstack' ) }</th>
								<th>{ __( 'Type', 'vocalstack' ) }</th>
								<th>{ __( 'Length', 'vocalstack' ) }</th>
								<th>{ __( 'Language', 'vocalstack' ) }</th>
								<th>{ __( 'Speakers', 'vocalstack' ) }</th>
								<th>{ __( 'Transcript', 'vocalstack' ) }</th>
								<th className="vocalstack-media__actions-head">
									<span className="screen-reader-text">{ __( 'Actions', 'vocalstack' ) }</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{ rows.length === 0 && (
								<tr>
									<td colSpan="9">
										{ status === 'all' && ! query
											? __( 'No audio or video in the Media Library yet.', 'vocalstack' )
											: __( 'No files match.', 'vocalstack' ) }
									</td>
								</tr>
							) }
							{ rows.map( ( row ) => {
								const pending = PENDING.includes( row.state );
								return (
									<tr key={ row.id } className={ [ playing === row.id && 'is-playing', selected.has( row.id ) && 'is-selected' ].filter( Boolean ).join( ' ' ) }>
										<th scope="row" className="check-column">
											<input
												type="checkbox"
												checked={ selected.has( row.id ) }
												onChange={ () => toggleSelected( row.id ) }
												/* translators: %s: file title */
												aria-label={ sprintf( __( 'Select %s', 'vocalstack' ), row.title ) }
											/>
										</th>
										<td className="vocalstack-media__play">
											<Button
												icon={ playing === row.id ? pause : play }
												label={ playing === row.id ? __( 'Pause', 'vocalstack' ) : __( 'Play', 'vocalstack' ) }
												size="compact"
												disabled={ ! row.url }
												onClick={ () => toggle( row ) }
											/>
										</td>
										<td>
											<a href={ row.editUrl }>
												<strong>{ row.title }</strong>
											</a>
										</td>
										<td>{ row.kind === 'video' ? __( 'Video', 'vocalstack' ) : __( 'Audio', 'vocalstack' ) }</td>
										<td>{ row.length || '—' }</td>
										<td>
											<Languages row={ row } />
										</td>
										<td title={ row.speakers === null && row.state === 'done' ? __( 'Speakers were not identified for this transcript.', 'vocalstack' ) : undefined }>
											{ row.speakers ?? '—' }
										</td>
										<td>
											<Status row={ row } />
										</td>
										<td className="vocalstack-media__actions">
											{ pending ? (
												<Button variant="secondary" size="compact" isDestructive disabled={ busy[ row.id ] } onClick={ () => act( row, 'stop' ) }>
													{ __( 'Stop', 'vocalstack' ) }
												</Button>
											) : (
												<Button
													variant={ row.state === 'done' ? 'tertiary' : 'secondary' }
													size="compact"
													isBusy={ busy[ row.id ] }
													disabled={ busy[ row.id ] }
													onClick={ () => act( row, 'transcribe' ) }
												>
													{ row.state === 'done' ? __( 'Transcribe again', 'vocalstack' ) : __( 'Transcribe', 'vocalstack' ) }
												</Button>
											) }
											{ row.state === 'done' && (
												<Button variant="link" href={ `${ row.editUrl }#vocalstack` }>
													{ __( 'View', 'vocalstack' ) }
												</Button>
											) }
										</td>
									</tr>
								);
							} ) }
						</tbody>
					</table>
				) }

				<div className="vocalstack-media__footer">
					<span>{ sprintf( /* translators: %s: number of files */ _n( '%s file', '%s files', total, 'vocalstack' ), total.toLocaleString() ) }</span>
					{ pages > 1 && (
						<span className="vocalstack-media__pager">
							<Button variant="secondary" size="compact" disabled={ page <= 1 } onClick={ () => setPage( page - 1 ) }>
								{ __( 'Previous', 'vocalstack' ) }
							</Button>
							<span>{ sprintf( /* translators: 1: page, 2: pages */ __( 'Page %1$d of %2$d', 'vocalstack' ), page, pages ) }</span>
							<Button variant="secondary" size="compact" disabled={ page >= pages } onClick={ () => setPage( page + 1 ) }>
								{ __( 'Next', 'vocalstack' ) }
							</Button>
						</span>
					) }
				</div>
			</CardBody>
		</Card>
	);
}

/**
 * "Your plan transcribes N files at once: X start now, the other Y wait their
 * turn." The numbers are VocalStack's; `started` caps them when some files
 * did not start.
 *
 * @param {{limit: number, now: number, wait: number}} note    From queueNote.
 * @param {number}                                    started How many started.
 */
function queueText( note, started ) {
	const now = Math.min( note.now, started );
	const wait = started - now;
	if ( wait <= 0 ) return '';
	const plan = sprintf( /* translators: %d: files at once */ _n( 'Your plan transcribes %d file at once', 'Your plan transcribes %d files at once', note.limit, 'vocalstack' ), note.limit );
	const rest =
		now > 0
			? sprintf( /* translators: 1: files starting now, 2: files waiting */ _n( '%1$d starts now, the other %2$d wait their turn.', '%1$d start now, the other %2$d wait their turn.', now, 'vocalstack' ), now, wait )
			: sprintf( /* translators: %d: files waiting */ _n( 'others are running, so this one waits its turn.', 'others are running, so these %d wait their turn.', wait, 'vocalstack' ), wait );
	return `${ plan }: ${ rest }`;
}

/**
 * Edit the selected files' title, caption and description, each its own,
 * in one place. Saved through WordPress's own media endpoint.
 *
 * @param {Object}        props
 * @param {Array<Object>} props.rows    The selected rows.
 * @param {Function}      props.onClose Close without saving.
 * @param {Function}      props.onSaved Called with the number saved.
 */
function EditFiles( { rows, onClose, onSaved } ) {
	const [ fields, setFields ] = useState( null );
	const [ saving, setSaving ] = useState( false );
	const [ errors, setErrors ] = useState( [] );
	const loaded = useRef( {} );

	useEffect( () => {
		let gone = false;
		Promise.all(
			rows.map( ( r ) =>
				apiFetch( { path: addQueryArgs( `/wp/v2/media/${ r.id }`, { context: 'edit', _fields: 'id,title,caption,description' } ) } )
					.then( ( m ) => ( { id: r.id, title: m.title?.raw ?? r.title, caption: m.caption?.raw ?? '', description: m.description?.raw ?? '' } ) )
					.catch( ( e ) => ( { id: r.id, title: r.title, caption: '', description: '', error: errorMessage( e ) || __( 'Could not load this file.', 'vocalstack' ) } ) )
			)
		).then( ( list ) => {
			if ( gone ) return;
			loaded.current = Object.fromEntries( list.map( ( f ) => [ f.id, f ] ) );
			setFields( list );
		} );
		return () => {
			gone = true;
		};
		// The selection is fixed while the dialog is open.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [] );

	const change = ( id, key, value ) => setFields( ( list ) => list.map( ( f ) => ( f.id === id ? { ...f, [ key ]: value } : f ) ) );

	const save = async () => {
		setSaving( true );
		setErrors( [] );
		// Only what changed, so a file that could not be loaded is not blanked.
		const changed = fields
			.filter( ( f ) => ! f.error )
			.map( ( f ) => {
				const before = loaded.current[ f.id ];
				const data = {};
				[ 'title', 'caption', 'description' ].forEach( ( k ) => {
					if ( f[ k ] !== before[ k ] ) data[ k ] = f[ k ];
				} );
				return { f, data };
			} )
			.filter( ( c ) => Object.keys( c.data ).length );
		const failed = [];
		await Promise.all(
			changed.map( ( { f, data } ) =>
				apiFetch( { path: `/wp/v2/media/${ f.id }`, method: 'POST', data } ).catch( ( e ) => failed.push( `${ f.title }: ${ errorMessage( e ) || __( 'not saved', 'vocalstack' ) }` ) )
			)
		);
		setSaving( false );
		if ( failed.length ) {
			setErrors( failed );
			return;
		}
		onSaved( changed.length );
	};

	return (
		<Modal title={ sprintf( /* translators: %d: number of files */ _n( 'Edit %d file', 'Edit %d files', rows.length, 'vocalstack' ), rows.length ) } onRequestClose={ onClose } size="medium">
			{ fields === null ? (
				<Spinner />
			) : (
				<div className="vocalstack-media__edit">
					{ errors.length > 0 && (
						<Notice status="error" isDismissible={ false }>
							<ul>
								{ errors.map( ( e, i ) => (
									<li key={ i }>{ e }</li>
								) ) }
							</ul>
						</Notice>
					) }
					{ fields.map( ( f ) => (
						<fieldset key={ f.id } className="vocalstack-media__edit-file" disabled={ saving || !! f.error }>
							{ f.error && (
								<Notice status="warning" isDismissible={ false }>
									{ f.error }
								</Notice>
							) }
							<TextControl label={ __( 'Title', 'vocalstack' ) } value={ f.title } onChange={ ( v ) => change( f.id, 'title', v ) } __nextHasNoMarginBottom />
							<TextareaControl label={ __( 'Caption', 'vocalstack' ) } rows={ 2 } value={ f.caption } onChange={ ( v ) => change( f.id, 'caption', v ) } __nextHasNoMarginBottom />
							<TextareaControl label={ __( 'Description', 'vocalstack' ) } rows={ 2 } value={ f.description } onChange={ ( v ) => change( f.id, 'description', v ) } __nextHasNoMarginBottom />
						</fieldset>
					) ) }
				</div>
			) }
			<div className="vocalstack-media__modal-actions">
				<Button variant="secondary" onClick={ onClose } disabled={ saving }>
					{ __( 'Cancel', 'vocalstack' ) }
				</Button>
				<Button variant="primary" onClick={ save } isBusy={ saving } disabled={ saving || fields === null }>
					{ __( 'Save', 'vocalstack' ) }
				</Button>
			</div>
		</Modal>
	);
}
