/**
 * A recording the browser can't play.
 *
 * VocalStack stores every recording as Opus in MP4 (`.m4a`); `format=mp3`
 * answers that file too. Safari before iOS 17 / macOS Sonoma can't play it,
 * so instead of a dead player the widget says why.
 */
import { __ } from '@wordpress/i18n';
import { status } from './dom';

/** Whether this browser can play Opus in MP4. */
export function playsOpusMp4() {
	try {
		return document.createElement( 'audio' ).canPlayType( 'audio/mp4; codecs="opus"' ) !== '';
	} catch {
		return true;
	}
}

/**
 * The message for a media element that failed to play its source, or null
 * for a failure that isn't the format.
 *
 * @param {MediaError|null} error   The element's error.
 * @param {boolean}         [opus]  Whether the browser plays Opus in MP4.
 */
export function unplayableMessage( error, opus = playsOpusMp4() ) {
	if ( ! error || error.code !== 4 ) {
		return null; // MEDIA_ERR_SRC_NOT_SUPPORTED only: a network hiccup is not the format.
	}
	return opus
		? __( 'This recording can’t be played right now. Try again later.', 'vocalstack' )
		: __( 'This browser can’t play this recording. Update Safari (iOS 17 or macOS Sonoma or later), or use another browser.', 'vocalstack' );
}

/**
 * Say so in the status line when the element can't play its source.
 *
 * @param {HTMLMediaElement|null} media The player.
 * @param {HTMLElement|null}      line  The status line.
 */
export function unplayable( media, line ) {
	if ( ! media || ! line ) {
		return;
	}
	media.addEventListener( 'error', () => {
		// An element with no source (the player waiting for one) errors too: not worth a word.
		if ( ! media.getAttribute( 'src' ) ) {
			return;
		}
		const message = unplayableMessage( media.error );
		if ( message ) {
			line.hidden = false;
			status( line, message, true );
		}
	} );
}
