/**
 * The original background (music, ambience) under a live broadcast's spoken
 * translations.
 *
 * VocalStack separates a live recording's background from its speech and,
 * to a listener who hears a voice and asked for it (`subscribe.update`
 * `background`), sends it in pieces of about a second (`transcript.background`:
 * base64 Ogg/Opus, `startS`/`endS` on the recording's clock, the clock of a
 * line's `start`). The pieces play at the moment of the line being read, under
 * its voice, and play on between lines. A listener who joined late asks for
 * the stored parts of a time it holds no piece for (`backgroundFromS`, answered
 * by `recording.backgroundParts`), once per 120 s window.
 *
 * Decoding is the browser's: one that can't decode Ogg/Opus in WebAudio
 * (older Safari) simply plays no background.
 */

/** The window VocalStack answers `backgroundFromS` with. */
export const WINDOW_S = 120;
/** Re-align the background to the line being read only when it drifted this far. */
const DRIFT_S = 1.5;
/** Pieces this far behind what is playing are forgotten. */
const KEEP_BEHIND_S = 30;
// Most decoded audio kept ahead of the playing position, or before anything
// plays: about 1 MB a second decoded, so a broadcast heard for an hour must
// not keep its whole background. Older pieces are asked for again if needed.
const KEEP_MAX_S = 180;
// Pieces are handed to the audio context only this far ahead of what plays,
// and the rest as playing reaches them: a listener who picked a line long ago
// is far behind the newest pieces, which must not all be scheduled (and held).
const SCHEDULE_AHEAD_S = 20;
const TICK_MS = 5000;
const GAIN = 0.55;

/**
 * Decode base64 into bytes.
 *
 * @param {string} b64 Base64.
 * @return {ArrayBuffer} The bytes.
 */
function bytes( b64 ) {
	const raw = window.atob( b64 );
	const out = new Uint8Array( raw.length );
	for ( let i = 0; i < raw.length; i++ ) {
		out[ i ] = raw.charCodeAt( i );
	}
	return out.buffer;
}

/** Which 120 s window a second of the recording falls in. */
export const windowOf = ( s ) => Math.floor( Math.max( 0, s ) / WINDOW_S );

export default class Background {
	/**
	 * @param {Object}   on
	 * @param {Function} on.ask Called with a second to ask the stored background from (`backgroundFromS`).
	 */
	constructor( on = {} ) {
		this.on = on;
		this.ctx = null;
		this.gain = null;
		this.pieces = new Map(); // startS → { startS, endS, buffer }
		this.sources = new Map(); // startS → AudioBufferSourceNode
		this.anchor = null; // { rec, at }: recording second `rec` plays at context time `at`.
		this.readyUntilS = 0;
		this.asked = new Map(); // window → untilS answered (or -1 while waiting)
		this.enabled = true;
		// Silent until the next line is read (the voice was paused, or the original audio plays instead).
		this.hushed = false;
	}

	/**
	 * Stop what plays and play nothing more until a line is read again
	 * (align()): the listener paused the voice, or hears the original instead.
	 */
	hush() {
		this.hushed = true;
		this.anchor = null;
		this.tick( false );
		this.sources.forEach( ( s ) => {
			try {
				s.stop();
			} catch {}
		} );
		this.sources.clear();
	}

	/** Start the audio context; call from a click so the browser lets it play. */
	start() {
		if ( this.ctx ) {
			this.ctx.resume?.().catch( () => {} );
			return;
		}
		const Context = window.AudioContext || window.webkitAudioContext;
		if ( ! Context ) {
			return;
		}
		try {
			this.ctx = new Context();
			this.gain = this.ctx.createGain();
			this.gain.gain.value = this.enabled ? GAIN : 0;
			this.gain.connect( this.ctx.destination );
		} catch {
			this.ctx = null;
		}
	}

	/**
	 * Turn the background on or off for this listener.
	 *
	 * @param {boolean} on On.
	 */
	setEnabled( on ) {
		this.enabled = on;
		if ( this.gain ) {
			this.gain.gain.value = on ? GAIN : 0;
		}
	}

	/** The recording second playing now, or null before anything was aligned. */
	now() {
		if ( ! this.anchor || ! this.ctx ) {
			return null;
		}
		return this.anchor.rec + ( this.ctx.currentTime - this.anchor.at );
	}

	/**
	 * A `transcript.background` piece.
	 *
	 * @param {Object} frame `startS`, `endS`, `audio`, maybe `readyUntilS`.
	 */
	piece( frame ) {
		if ( typeof frame.readyUntilS === 'number' ) {
			this.readyUntilS = Math.max( this.readyUntilS, frame.readyUntilS );
		}
		if ( ! frame.audio || typeof frame.startS !== 'number' ) {
			return;
		}
		let data;
		try {
			data = bytes( frame.audio );
		} catch {
			return;
		}
		this.add( frame.startS, frame.endS, data );
	}

	/**
	 * A `recording.backgroundParts` answer.
	 *
	 * @param {Object} frame `parts` (`startS`, `endS`, `url`), `untilS`, `fromS`, `reset`.
	 */
	parts( frame ) {
		if ( frame.reset ) {
			this.clear();
		}
		if ( typeof frame.untilS === 'number' ) {
			if ( typeof frame.fromS === 'number' ) {
				this.asked.set( windowOf( frame.fromS ), frame.untilS );
			}
			this.readyUntilS = Math.max( this.readyUntilS, frame.untilS );
		}
		( frame.parts || [] ).forEach( ( p ) => {
			if ( typeof p.startS !== 'number' || ! p.url || this.pieces.has( p.startS ) ) {
				return;
			}
			window
				.fetch( p.url )
				.then( ( r ) => ( r.ok ? r.arrayBuffer() : Promise.reject() ) )
				.then( ( data ) => this.add( p.startS, p.endS, data ) )
				.catch( () => {} );
		} );
	}

	/** Drop every piece and stop what is playing (the parts were made again, or background was turned off). */
	clear() {
		this.sources.forEach( ( s ) => {
			try {
				s.stop();
			} catch {}
		} );
		this.sources.clear();
		this.pieces.clear();
		this.asked.clear();
	}

	/** Stop for good (the broadcast moved on). */
	stop() {
		this.clear();
		this.tick( false );
		this.anchor = null;
		this.readyUntilS = 0;
		this.ctx?.close?.().catch( () => {} );
		this.ctx = null;
		this.gain = null;
	}

	add( startS, endS, data ) {
		if ( ! this.ctx || this.pieces.has( startS ) ) {
			return;
		}
		const ctx = this.ctx;
		let decoding;
		try {
			decoding = ctx.decodeAudioData( data );
		} catch {
			return;
		}
		Promise.resolve( decoding )
			.then( ( buffer ) => {
				if ( this.ctx !== ctx || ! buffer ) {
					return;
				}
				const piece = { startS, endS: typeof endS === 'number' ? endS : startS + buffer.duration, buffer };
				this.pieces.set( startS, piece );
				this.schedule( piece );
				this.prune();
			} )
			.catch( () => {} );
	}

	/**
	 * The line whose voice starts now begins at `startS` of the recording:
	 * play the background from there (if it drifted), and ask for the stored
	 * background when no piece covers it.
	 *
	 * @param {number} startS The line's start.
	 */
	align( startS ) {
		if ( ! this.ctx || typeof startS !== 'number' || ! Number.isFinite( startS ) ) {
			return;
		}
		this.hushed = false;
		const at = this.now();
		if ( at !== null && Math.abs( at - startS ) < DRIFT_S ) {
			return;
		}
		this.sources.forEach( ( s ) => {
			try {
				s.stop();
			} catch {}
		} );
		this.sources.clear();
		this.anchor = { rec: startS, at: this.ctx.currentTime };
		this.tick( true );
		this.pieces.forEach( ( piece ) => this.schedule( piece ) );
		this.prune();
		const covered = [ ...this.pieces.values() ].some( ( p ) => p.startS <= startS && p.endS > startS );
		if ( ! covered ) {
			this.ask( startS );
		}
	}

	/**
	 * Ask for the stored background from a second, once per window, and again
	 * only once more of it is stored than the last answer reached.
	 *
	 * @param {number} fromS Second of the recording.
	 */
	ask( fromS ) {
		if ( ! this.readyUntilS || fromS >= this.readyUntilS ) {
			return; // Nothing stored there yet.
		}
		const w = windowOf( fromS );
		const answered = this.asked.get( w );
		if ( answered !== undefined && ( answered < 0 || answered >= Math.min( this.readyUntilS, ( w + 1 ) * WINDOW_S ) || fromS < answered ) ) {
			return;
		}
		this.asked.set( w, -1 );
		this.on.ask?.( fromS );
	}

	schedule( piece ) {
		if ( this.hushed || ! this.anchor || ! this.ctx || this.sources.has( piece.startS ) ) {
			return;
		}
		const now = this.ctx.currentTime;
		const rec = this.anchor.rec + ( now - this.anchor.at );
		if ( piece.endS <= rec ) {
			return;
		}
		if ( piece.startS > rec + SCHEDULE_AHEAD_S ) {
			return; // Later: tick() schedules it as playing reaches it.
		}
		const when = this.anchor.at + ( piece.startS - this.anchor.rec );
		const source = this.ctx.createBufferSource();
		source.buffer = piece.buffer;
		source.connect( this.gain );
		try {
			if ( when >= now ) {
				source.start( when );
			} else {
				source.start( now, Math.min( piece.buffer.duration, rec - piece.startS ) );
			}
		} catch {
			return;
		}
		source.onended = () => {
			if ( this.sources.get( piece.startS ) === source ) {
				this.sources.delete( piece.startS );
			}
		};
		this.sources.set( piece.startS, source );
	}

	/**
	 * Schedule what playing has come near, now and every few seconds while a
	 * line is being read; stop doing so with `false`.
	 *
	 * @param {boolean} on Run or stop.
	 */
	tick( on ) {
		if ( ! on ) {
			clearInterval( this.ticker );
			this.ticker = null;
			return;
		}
		this.ticker ??= setInterval( () => {
			if ( this.hushed || ! this.anchor ) {
				return;
			}
			this.pieces.forEach( ( piece ) => this.schedule( piece ) );
			this.prune();
		}, TICK_MS );
	}

	/**
	 * Keep only what can still play soon: from KEEP_BEHIND_S behind what plays
	 * to KEEP_MAX_S ahead of it (before anything plays, the newest KEEP_MAX_S).
	 * A stretch dropped can be asked for again (backgroundFromS).
	 */
	prune() {
		const rec = this.now();
		let newest = -Infinity;
		this.pieces.forEach( ( p ) => {
			newest = Math.max( newest, p.endS );
		} );
		this.pieces.forEach( ( p, key ) => {
			if ( rec !== null && p.endS < rec - KEEP_BEHIND_S ) {
				// Played: its source has ended (onended may not have been heard).
				this.pieces.delete( key );
				this.sources.delete( key );
				// Picking that line again may ask for it again.
				this.asked.delete( windowOf( p.startS ) );
				return;
			}
			const drop = rec !== null ? p.startS > rec + KEEP_MAX_S : p.endS < newest - KEEP_MAX_S;
			if ( drop && ! this.sources.has( key ) ) {
				this.pieces.delete( key );
				this.asked.delete( windowOf( p.startS ) );
			}
		} );
	}
}
