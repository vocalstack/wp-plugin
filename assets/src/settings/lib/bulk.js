/**
 * Bulk actions on the Media Library tab: which selected files an action
 * applies to, the plan check for transcribing several at once, and running
 * the per-file requests a few at a time.
 */
import { __ } from '@wordpress/i18n';

export const PENDING = [ 'queued', 'fetching', 'cropping', 'transcribing' ];

/** Errors that are about one file: the others can still start. */
const FILE_ERRORS = [ 'vocalstack_not_media', 'vocalstack_no_file', 'rest_forbidden' ];

/**
 * The plan that transcribes one file at a time: Pay as you go. Unknown when
 * the balance could not be read (a key without billing access), and then the
 * bulk action is not refused here.
 *
 * @param {Object|null} balance The `/balance` answer, or null.
 */
export const onlyOneAtATime = ( balance ) => balance?.enabled !== false && balance?.planId === 'payg';

/**
 * What transcribing the selected rows would do.
 *
 * @param {Array<Object>} rows  The rows on screen.
 * @param {Set<number>}   ids   The selected ids.
 * @param {boolean}       again Whether files with a transcript are transcribed again.
 * @return {{start: Array<Object>, pending: Array<Object>, done: Array<Object>}} The rows to start, the ones already running, and the ones that already have a transcript.
 */
export function transcribeTargets( rows, ids, again = false ) {
	const selected = rows.filter( ( r ) => ids.has( r.id ) );
	const pending = selected.filter( ( r ) => PENDING.includes( r.state ) );
	const done = selected.filter( ( r ) => r.state === 'done' );
	const start = selected.filter( ( r ) => ! PENDING.includes( r.state ) && ( again || r.state !== 'done' ) );
	return { start, pending, done };
}

/**
 * The selected rows that are running.
 *
 * @param {Array<Object>} rows The rows on screen.
 * @param {Set<number>}   ids  The selected ids.
 */
export const stopTargets = ( rows, ids ) => rows.filter( ( r ) => ids.has( r.id ) && PENDING.includes( r.state ) );

/**
 * Run `fn` on each item, `concurrency` at a time. After an error that is not
 * about the file itself (no balance, a plan limit, the key refused), nothing
 * more is started: each later file would fail the same way, and be marked failed.
 *
 * @param {Array}    items               The items.
 * @param {Function} fn                  Async; given an item.
 * @param {Object}   options             Options.
 * @param {number}   options.concurrency At most this many at once.
 * @param {Function} options.onDone      Called with (item, result, error) after each.
 * @return {Promise<{stoppedBy: Object|null, notStarted: Array}>} The error that stopped the run, and the items never started.
 */
export async function runEach( items, fn, { concurrency = 3, onDone = () => {} } = {} ) {
	const queue = [ ...items ];
	let stoppedBy = null;
	const worker = async () => {
		while ( queue.length && ! stoppedBy ) {
			const item = queue.shift();
			try {
				onDone( item, await fn( item ), null );
			} catch ( e ) {
				onDone( item, null, e );
				if ( ! FILE_ERRORS.includes( e?.code ) ) {
					stoppedBy = stoppedBy ?? e;
				}
			}
		}
	};
	await Promise.all( Array.from( { length: Math.max( 1, Math.min( concurrency, items.length ) ) }, worker ) );
	return { stoppedBy, notStarted: queue };
}

/**
 * One text file with every transcript, each under its file's title.
 *
 * @param {Array<{title: string, transcript: string}>} items The files.
 */
export function transcriptsText( items ) {
	return items
		.filter( ( i ) => i.transcript )
		.map( ( i ) => `${ i.title }\n${ '='.repeat( Math.max( 3, i.title.length ) ) }\n\n${ i.transcript.trim() }\n` )
		.join( '\n\n' );
}

export const premiumMessage = () => __( 'Transcribing several files at once is a Premium feature. On Pay as you go, transcribe one file at a time, or upgrade to Premium.', 'vocalstack' );
