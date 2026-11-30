/**
 * Following a player word by word: a tick on every frame while it plays (the
 * browser's own `timeupdate` comes about four times a second, too coarse for
 * words), and which word of a sentence is being spoken.
 */

/**
 * Call `tick( time )` on every frame while the media plays, and once on each
 * seek, pause and load, so the highlight is right when it stands still too.
 *
 * @param {HTMLMediaElement} media The player.
 * @param {Function}         tick  Called with the current time in seconds.
 */
export function everyFrame( media, tick ) {
	let frame = 0;
	const once = () => tick( media.currentTime );
	const loop = () => {
		once();
		frame = media.paused || media.ended ? 0 : window.requestAnimationFrame( loop );
	};
	const start = () => {
		if ( ! frame ) {
			frame = window.requestAnimationFrame( loop );
		}
	};
	media.addEventListener( 'play', start );
	media.addEventListener( 'playing', start );
	[ 'timeupdate', 'seeked', 'pause', 'ended' ].forEach( ( name ) => media.addEventListener( name, once ) );
	if ( ! media.paused ) {
		start();
	}
}

/**
 * The word being spoken at `time`: the last one that has started, so the gap
 * between two words keeps the first lit rather than flickering.
 *
 * @param {Array}  words Each `{ start }` or `[ start, … ]`, in order.
 * @param {number} time  Seconds.
 * @return {number} Its index, or -1 before the first word.
 */
export function wordIndexAt( words, time ) {
	let at = -1;
	for ( let i = 0; i < words.length; i++ ) {
		const start = Array.isArray( words[ i ] ) ? words[ i ][ 0 ] : words[ i ].start;
		if ( start > time ) {
			break;
		}
		at = i;
	}
	return at;
}

/**
 * Follow a rendered transcript: light the sentence at the player's time and,
 * where its words are timed (`.vocalstack-transcript__word[data-start]`), the
 * word being spoken.
 *
 * @param {HTMLElement} el The transcript.
 * @return {Function} `highlight( time )`; call `highlight.reset()` after the transcript is rendered again.
 */
export function highlighter( el ) {
	let sentences = null;
	let sentence = null;
	let word = null;
	const read = () =>
		[ ...el.querySelectorAll( '.vocalstack-transcript__sentence' ) ].map( ( node ) => ( {
			node,
			start: Number( node.dataset.start ),
			end: Number( node.dataset.end ),
			words: [ ...node.querySelectorAll( '.vocalstack-transcript__word' ) ].map( ( w ) => ( { node: w, start: Number( w.dataset.start ) } ) ),
		} ) );
	const highlight = ( time ) => {
		sentences ??= read();
		const next = sentence && time >= sentence.start && time < sentence.end ? sentence : sentences.find( ( s ) => time >= s.start && time < s.end ) ?? null;
		if ( next !== sentence ) {
			sentence?.node.classList.remove( 'is-current' );
			next?.node.classList.add( 'is-current' );
			sentence = next;
		}
		const nextWord = next?.words.length ? next.words[ wordIndexAt( next.words, time ) ]?.node ?? null : null;
		if ( nextWord !== word ) {
			word?.classList.remove( 'is-current' );
			nextWord?.classList.add( 'is-current' );
			word = nextWord;
		}
		return next?.node ?? null;
	};
	highlight.reset = () => {
		sentences = null;
		sentence = null;
		word = null;
	};
	return highlight;
}
