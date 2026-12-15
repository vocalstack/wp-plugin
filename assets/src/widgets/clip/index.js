/**
 * The clip widget: a quoted stretch of a transcription. Play starts the audio
 * at the clip's start and stops it at its end.
 *
 * A Media Library file's words and address are in the page; a VocalStack
 * transcription's come from /widgets/clip (an address with a media token,
 * never the site's key).
 */
import { __ } from '@wordpress/i18n';
import { api, boot, part, status } from '../shared/dom';
import { unplayableMessage } from '../shared/playable';
import './clip.scss';

boot( 'clip', async ( root, config ) => {
	const quote = part( root, 'quote' );
	const button = part( root, 'play' );
	const media = part( root, 'media' );
	const line = part( root, 'status' );
	const start = Number( config.start ) || 0;
	const end = config.end === null || config.end === undefined ? null : Number( config.end );
	let url = config.audioUrl || '';

	if ( ! url ) {
		try {
			const data = await api( config, 'widgets/clip', { params: { ticket: config.ticket } } );
			url = data.audioUrl;
			quote.textContent = data.text;
		} catch ( error ) {
			status( line, error.message, true );
			return;
		}
	}

	const playing = ( on ) => {
		button.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		button.textContent = on ? __( 'Stop', 'vocalstack' ) : __( 'Play', 'vocalstack' );
	};
	const stop = () => media.pause();
	// The button follows the audio itself, so it is right while the audio is still loading too.
	media.addEventListener( 'play', () => playing( true ) );
	media.addEventListener( 'pause', () => playing( false ) );

	media.addEventListener( 'timeupdate', () => {
		if ( end !== null && media.currentTime >= end ) {
			stop();
		}
	} );
	media.addEventListener( 'ended', () => playing( false ) );
	media.addEventListener( 'error', () => {
		playing( false );
		status( line, unplayableMessage( media.error ) || __( 'The audio could not be played.', 'vocalstack' ), true );
	} );

	button.disabled = false;
	button.addEventListener( 'click', () => {
		if ( ! media.paused ) {
			stop();
			return;
		}
		status( line, '' );
		if ( ! media.src ) {
			// The fragment makes the browser fetch from the clip's start rather than the file's.
			media.src = `${ url }#t=${ start }${ end !== null ? `,${ end }` : '' }`;
		}
		try {
			media.currentTime = start;
		} catch {
			// Not seekable before its metadata arrives: the fragment places it.
		}
		media.play().catch( () => playing( false ) );
	} );
} );
