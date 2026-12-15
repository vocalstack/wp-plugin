/**
 * What a live recording's publisher should be told before VocalStack ends it.
 *
 * VocalStack ends a live recording on its own when it reaches its longest
 * length (`maxDurationS`) or after `maxSilenceS` seconds with no speech
 * transcribed (an hour unless the creator set less). It announces both on the
 * listener sockets, not on the publisher's, so the publisher works them out
 * from what it already has: the recording's limits and the time of the last
 * line it heard. The socket's `session.done` then says which one it was.
 *
 * Shared by the record widget and the admin's live recorder.
 */
import { __, _n, sprintf } from '@wordpress/i18n';

/** Warn this long before the time limit. */
export const TIME_WARNING_S = 600;
/** Warn this long before a silence ends the recording. */
export const SILENCE_WARNING_S = 60;

/**
 * A length people read: "45 seconds", "5 minutes", "1 hour".
 *
 * @param {number} seconds Seconds.
 */
export function span( seconds ) {
	const s = Math.max( 0, Math.round( seconds ) );
	if ( s < 90 ) {
		/* translators: %d: seconds */
		return sprintf( _n( '%d second', '%d seconds', s, 'vocalstack' ), s );
	}
	if ( s < 5400 ) {
		const m = Math.round( s / 60 );
		/* translators: %d: minutes */
		return sprintf( _n( '%d minute', '%d minutes', m, 'vocalstack' ), m );
	}
	const h = Math.round( s / 360 ) / 10;
	/* translators: %s: hours, maybe with one decimal */
	return sprintf( _n( '%s hour', '%s hours', h, 'vocalstack' ), String( h ) );
}

/**
 * The warning to show now, or null.
 *
 * @param {Object} now
 * @param {number} now.elapsed     Seconds since the recording started.
 * @param {number} [now.maxSeconds]  Its time limit, 0 or absent for none known.
 * @param {number} [now.silent]      Seconds since speech was last heard.
 * @param {number} [now.maxSilenceS] Seconds of silence that end it, 0 or absent for none known.
 * @return {{kind: 'silence'|'time', endsInS: number, text: string}|null} The warning.
 */
export function liveNotice( { elapsed, maxSeconds = 0, silent = 0, maxSilenceS = 0 } ) {
	if ( maxSilenceS > 0 && silent >= Math.max( maxSilenceS - SILENCE_WARNING_S, maxSilenceS / 2 ) ) {
		const endsInS = Math.max( 0, maxSilenceS - silent );
		return {
			kind: 'silence',
			endsInS,
			/* translators: 1: how long nothing was said, 2: time left */
			text: sprintf( __( 'Nothing has been said for %1$s. The recording ends in %2$s unless someone speaks.', 'vocalstack' ), span( silent ), span( endsInS ) ),
		};
	}
	if ( maxSeconds > 0 ) {
		const endsInS = maxSeconds - elapsed;
		if ( endsInS <= TIME_WARNING_S && endsInS > 0 ) {
			return {
				kind: 'time',
				endsInS,
				/* translators: %s: time left */
				text: sprintf( __( 'The recording reaches its time limit in %s.', 'vocalstack' ), span( endsInS ) ),
			};
		}
	}
	return null;
}

/**
 * Why VocalStack ended a recording, from `session.done`'s reason; null for an
 * ordinary stop.
 *
 * @param {string} reason        `session.done` reason.
 * @param {number} [maxSilenceS] The recording's silence limit.
 */
export function endedMessage( reason, maxSilenceS = 0 ) {
	if ( reason === 'max_duration' ) {
		return __( 'The recording reached its time limit.', 'vocalstack' );
	}
	if ( reason === 'max_silence' ) {
		return maxSilenceS
			? /* translators: %s: how long */ sprintf( __( 'The recording ended after %s with nothing said.', 'vocalstack' ), span( maxSilenceS ) )
			: __( 'The recording ended after a long time with nothing said.', 'vocalstack' );
	}
	return null;
}
