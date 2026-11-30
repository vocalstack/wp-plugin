/**
 * Front end: click a sentence, a word or a timestamp to seek, and highlight the
 * sentence and the word being spoken. A transcript follows its own player, or else the audio/video
 * on the page that plays the same file.
 */
import domReady from '@wordpress/dom-ready';
import { everyFrame, highlighter } from '../shared/words';

const mediaFor = ( transcript ) => {
	const own = transcript.querySelector( 'audio, video' );
	if ( own ) return own;
	const src = transcript.dataset.src;
	return [ ...document.querySelectorAll( 'audio, video' ) ].find(
		( m ) => m.currentSrc === src || m.src === src || m.querySelector( `source[src="${ CSS.escape( src ) }"]` )
	);
};

const follow = ( transcript ) => {
	const media = mediaFor( transcript );
	if ( ! media ) return;
	transcript.classList.add( 'is-linked' );

	transcript.addEventListener( 'click', ( event ) => {
		const target = event.target.closest( '[data-start]' );
		if ( ! target || ! transcript.contains( target ) ) return;
		media.currentTime = Number( target.dataset.start );
		media.play?.();
	} );

	// The sentence being spoken, and the word in it where the words are timed.
	everyFrame( media, highlighter( transcript ) );
};

domReady( () => document.querySelectorAll( '.vocalstack-transcript' ).forEach( follow ) );
