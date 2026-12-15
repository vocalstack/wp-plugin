/**
 * A spoken translation, played a sentence at a time.
 *
 * VocalStack speaks any line of a recording on demand in a language it has a
 * voice for: `GET /v1/transcriptions/{id}/voice/{sentence}?lang=` answers with
 * that line as audio (Ogg/Opus, or CAF for Apple's media stack). Its own
 * reader plays a recording in another language this way, one line after
 * another through one audio element, fetching the next lines ahead; this does
 * the same. A live broadcast delivers its clips over the socket instead
 * (`push`), and the queue plays them as they come.
 *
 * Long lines may be spoken in pieces (`clips.parts`); `clips.rev` changes when
 * a line is corrected, so a cached clip of the old words isn't replayed.
 *
 * Live, a long line arrives in pieces while it is still being said
 * (`transcript.voice` `part`, `parts`, `more`): pieces play in `part` order,
 * and while the last piece received had `more` the queue waits for the next
 * one instead of moving on to a newer line, until a piece without `more` or a
 * `transcript.voiceStatus` `done` closes the line. A line already heard may
 * later get one further part (words a correction joined to it): only that
 * part plays, once, next. No piece is ever played twice.
 */

const AHEAD = 2;
const SKIP_AFTER_MS = 1200;
/** Live: the longest wait for the rest of a line spoken in pieces before reading on. */
export const HOLD_MS = 6000;

/** The container this browser plays Opus in: CAF on Safari/iOS, Ogg elsewhere. */
export function voiceFormat() {
	try {
		return document.createElement( 'audio' ).canPlayType( 'audio/x-caf; codecs=opus' ) === 'probably' ? 'caf' : 'ogg';
	} catch {
		return 'ogg';
	}
}

export default class VoiceQueue {
	/**
	 * @param {Object}   on
	 * @param {Function} on.sentence Called with the line being spoken (or null).
	 * @param {Function} on.state    Called with `playing`, `waiting`, `paused` or `ended`.
	 */
	constructor( on = {} ) {
		this.on = on;
		this.el = new window.Audio();
		this.el.preload = 'auto';
		this.items = [];
		this.index = -1;
		this.finite = true;
		this.playingNow = false;
		this.starved = false; // Live: played everything so far, waiting for the next clip.
		this.open = new Set(); // Live: lines whose last piece received had `more`.
		this.holding = null; // Live: the line whose next piece is awaited before moving on.
		this.holdTimer = 0;
		this.warm = new Map();
		this.el.addEventListener( 'ended', () => this.next() );
		this.el.addEventListener( 'playing', () => this.on.state?.( 'playing' ) );
		this.el.addEventListener( 'waiting', () => this.on.state?.( 'waiting' ) );
		this.el.addEventListener( 'error', () => {
			// A line VocalStack won't speak (hidden as unclear, or not found): read on.
			if ( this.playingNow ) {
				setTimeout( () => this.next(), SKIP_AFTER_MS );
			}
		} );
	}

	/**
	 * A finished transcription's lines, in reading order.
	 *
	 * @param {Object} reading
	 * @param {string} reading.api             API origin.
	 * @param {string} reading.transcriptionId Transcription.
	 * @param {string} reading.lang            Language.
	 * @param {Array}  reading.sentences       `{id}` in reading order.
	 * @param {Object} reading.clips           `parts`, `rev` by sentence id.
	 * @param {string} reading.media           A media token, or '' (a public broadcast needs none).
	 */
	load( { api, transcriptionId, lang, sentences, clips = {}, media = '' } ) {
		this.stop();
		this.finite = true;
		const format = voiceFormat();
		this.items = sentences.flatMap( ( s ) => {
			const parts = Math.max( 1, Number( clips.parts?.[ s.id ] ?? 1 ) || 1 );
			return Array.from( { length: parts }, ( _, part ) => {
				const q = new URLSearchParams( { lang, format } );
				if ( part > 0 ) {
					q.set( 'part', String( part ) );
				}
				if ( clips.rev?.[ s.id ] ) {
					q.set( 'v', clips.rev[ s.id ] );
				}
				if ( media ) {
					q.set( 'media', media );
				}
				return { id: s.id, part, src: `${ api }/v1/transcriptions/${ encodeURIComponent( transcriptionId ) }/voice/${ s.id }?${ q }` };
			} );
		} );
	}

	/** Live: clips arrive as they are spoken; the queue plays them in order and waits for more. */
	live() {
		this.stop();
		this.finite = false;
		this.items = [];
		this.open.clear();
	}

	/**
	 * A clip from the socket (`transcript.voice`).
	 *
	 * @param {Object}  clip        `id`, `src`, and for a piece of a line `part` (from 0) and `more`.
	 * @param {number}  clip.id     Sentence id.
	 * @param {string}  clip.src    Audio address.
	 * @param {number}  [clip.part] Which piece of the line.
	 * @param {boolean} [clip.more] More pieces of the line are coming.
	 * @return {boolean} Whether it was queued (false for a piece already held).
	 */
	push( clip ) {
		const part = Number( clip.part ) || 0;
		if ( this.items.some( ( item ) => item.id === clip.id && ( item.part || 0 ) === part ) ) {
			return false; // Audio is never repeated.
		}
		const item = { id: clip.id, src: clip.src, part };
		// Next to its own line, in part order; a line already (being) heard gets the piece next.
		let at = this.items.length;
		for ( let i = this.items.length - 1; i >= 0; i-- ) {
			if ( this.items[ i ].id === clip.id ) {
				at = ( this.items[ i ].part || 0 ) < part ? i + 1 : i;
				if ( ( this.items[ i ].part || 0 ) < part ) {
					break;
				}
			}
		}
		if ( at <= this.index ) {
			at = this.index + 1;
		}
		this.items.splice( at, 0, item );
		if ( clip.more ) {
			this.open.add( clip.id );
		} else {
			this.open.delete( clip.id );
		}
		if ( this.playingNow && this.starved && ( this.holding === null || this.holding === clip.id || ! this.open.has( this.holding ) ) ) {
			this.release();
		}
		return true;
	}

	/**
	 * `transcript.voiceStatus` `done`: a line spoken in pieces has no more.
	 *
	 * @param {number} id Sentence id.
	 */
	close( id ) {
		this.open.delete( id );
		if ( this.holding === id ) {
			this.release();
		}
	}

	/** Whether any clip of a line is queued. */
	has( id ) {
		return this.items.some( ( item ) => item.id === id );
	}

	/** Stop waiting: play the next clip, or wait for one to arrive. */
	release() {
		clearTimeout( this.holdTimer );
		this.holding = null;
		if ( ! this.playingNow ) {
			// Paused: resume() reads on from the next clip, or waits for one (not the last again).
			return;
		}
		if ( this.index + 1 < this.items.length ) {
			this.starved = false;
			this.go( this.index + 1 );
		} else {
			this.starved = true;
		}
	}

	/**
	 * Speak from a line (the first, if none is given).
	 *
	 * @param {number|null} id Sentence id.
	 */
	playFrom( id = null ) {
		const at = id === null ? 0 : this.items.findIndex( ( item ) => item.id === id );
		this.playingNow = true;
		this.go( Math.max( 0, at ) );
	}

	resume() {
		if ( this.index < 0 ) {
			if ( ! this.finite && ! this.items.length ) {
				// Live, nothing spoken yet: start with the first clip that arrives.
				this.playingNow = true;
				this.starved = true;
				this.on.state?.( 'waiting' );
				return;
			}
			this.playFrom();
			return;
		}
		this.playingNow = true;
		if ( this.starved ) {
			if ( this.index + 1 < this.items.length && ( this.holding === null || ! this.open.has( this.holding ) ) ) {
				// Clips came while paused: read on from the next one.
				this.go( this.index + 1 );
				return;
			}
			// Live and everything said was heard: the next clip plays when it comes (push), not the last one again.
			this.on.state?.( 'waiting' );
			return;
		}
		this.el.play().catch( () => {} );
		this.on.state?.( 'playing' );
	}

	pause() {
		this.playingNow = false;
		this.el.pause();
		this.on.state?.( 'paused' );
	}

	get playing() {
		return this.playingNow;
	}

	/** The line being spoken, or null. */
	get current() {
		return this.items[ this.index ]?.id ?? null;
	}

	stop() {
		this.playingNow = false;
		this.starved = false;
		clearTimeout( this.holdTimer );
		this.holding = null;
		this.el.pause();
		this.el.removeAttribute( 'src' );
		this.index = -1;
		this.warm.clear();
		this.on.sentence?.( null );
	}

	next() {
		if ( ! this.playingNow ) {
			return;
		}
		const now = this.items[ this.index ];
		if ( ! this.finite && now && this.open.has( now.id ) && ! this.items.slice( this.index + 1 ).some( ( item ) => item.id === now.id ) ) {
			// The rest of this line is still coming: wait for it rather than read a newer line first.
			this.starved = true;
			this.holding = now.id;
			clearTimeout( this.holdTimer );
			this.holdTimer = setTimeout( () => {
				this.open.delete( now.id );
				if ( this.holding === now.id ) {
					this.release();
				}
			}, HOLD_MS );
			return;
		}
		if ( this.index + 1 >= this.items.length ) {
			if ( this.finite ) {
				this.playingNow = false;
				this.on.sentence?.( null );
				this.on.state?.( 'ended' );
			} else {
				// Live: the next clip to arrive plays (push).
				this.starved = true;
			}
			return;
		}
		this.go( this.index + 1 );
	}

	go( index ) {
		const item = this.items[ index ];
		if ( ! item ) {
			return;
		}
		// Playing a line ends any wait: for the next clip (starved) or for the
		// rest of a line spoken in pieces (holding), which would otherwise move on
		// from a line the listener just picked.
		clearTimeout( this.holdTimer );
		this.holding = null;
		this.starved = false;
		const previous = this.items[ this.index ]?.id;
		this.index = index;
		this.el.src = item.src;
		this.el.play().catch( () => {} );
		if ( item.id !== previous ) {
			this.on.sentence?.( item.id );
		}
		this.on.state?.( 'waiting' );
		// Ask for the next lines now, so they are spoken by the time they're reached.
		for ( let i = index + 1; i <= index + AHEAD && i < this.items.length; i++ ) {
			const src = this.items[ i ].src;
			if ( ! this.warm.has( src ) ) {
				const ahead = new window.Audio();
				ahead.preload = 'auto';
				ahead.src = src;
				this.warm.set( src, ahead );
			}
		}
		if ( this.warm.size > 12 ) {
			[ ...this.warm.keys() ].slice( 0, this.warm.size - 12 ).forEach( ( k ) => this.warm.delete( k ) );
		}
	}
}
