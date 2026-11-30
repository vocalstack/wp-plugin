/**
 * Put a player for one transcription into a widget's stage: the server sends
 * the player's HTML (with its own signed ticket), and the player script on the
 * page takes it over.
 */
import { api } from './dom';

/**
 * @param {Object}      config          The asking widget's configuration.
 * @param {HTMLElement} stage           Where the player goes.
 * @param {string}      transcriptionId The transcription to play.
 * @param {number}      [start]         Seconds to start playing from.
 * @return {Promise<void>} Resolves once the player is in the page.
 */
export async function openPlayer( config, stage, transcriptionId, start ) {
	const mine = ( stage.vocalstackAsked = ( stage.vocalstackAsked ?? 0 ) + 1 );
	const { html } = await api( config, 'widgets/library/player', { params: { ticket: config.ticket, transcription: transcriptionId } } );
	// Two quick choices: the later one wins, whichever answer arrives last.
	if ( mine !== stage.vocalstackAsked ) {
		return;
	}
	stage.querySelectorAll( 'audio, video' ).forEach( ( m ) => m.pause() );
	// The server's own template output, as it would be in the page.
	stage.innerHTML = html;
	stage.hidden = false;
	const player = stage.querySelector( '[data-vocalstack]' );
	if ( player && Number.isFinite( start ) ) {
		player.dataset.vocalstackStart = String( start );
	}
	document.dispatchEvent( new CustomEvent( 'vocalstack:scan' ) );
}
