/**
 * The picture of a transcription that has one ("Show the video").
 *
 * `/widgets/player/source` says what there is (`video`):
 * - `file`: a video file (VocalStack's stored copy, or the Media Library video
 *   the site transcribed): a `<video>` in place of the audio.
 * - `youtube`: YouTube's own player (privacy-enhanced embed), wrapped so the
 *   transcript follows it as it follows a media element.
 *
 * `offset` is where the transcript's 0 is in the video (a link transcribed from
 * a later point): the wrapper's `currentTime` counts from there.
 *
 * When the picture can't be shown (a format this browser doesn't play, YouTube
 * blocked or unreachable), nothing changes: the audio plays as before.
 */

const YOUTUBE_API = 'https://www.youtube.com/iframe_api';
const YOUTUBE_HOST = 'https://www.youtube-nocookie.com';
const LOAD_MS = 10000;
// YouTube says a video may not be embedded just after its player is ready.
const REFUSAL_MS = 1500;
const TICK_MS = 250;

let youtube = null;

/** YouTube's IFrame API, loaded once. */
function loadYouTube() {
	if ( window.YT?.Player ) {
		return Promise.resolve( window.YT );
	}
	youtube ??= new Promise( ( resolve, reject ) => {
		const before = window.onYouTubeIframeAPIReady;
		window.onYouTubeIframeAPIReady = () => {
			before?.();
			resolve( window.YT );
		};
		const script = document.createElement( 'script' );
		script.src = YOUTUBE_API;
		script.async = true;
		script.onerror = () => reject( new Error( 'blocked' ) );
		document.head.appendChild( script );
		setTimeout( () => reject( new Error( 'timeout' ) ), LOAD_MS );
	} ).catch( ( error ) => {
		youtube = null;
		throw error;
	} );
	return youtube;
}

/**
 * The parts of a media element the transcript and the language menu use,
 * over a picture whose clock is not the transcript's.
 */
class Wrapped extends window.EventTarget {
	constructor( el, offset ) {
		super();
		this.el = el; // What is shown (hidden toggles it).
		this.offset = offset;
		this.tagName = 'VIDEO'; // A picture stays in view while a translation is spoken.
		this.error = null;
	}

	get hidden() {
		return this.el.hidden;
	}

	set hidden( value ) {
		this.el.hidden = value;
	}

	getAttribute() {
		return null;
	}

	load() {}

	emit( type ) {
		this.dispatchEvent( new window.Event( type ) );
	}
}

/** A `<video>` whose transcript starts `offset` seconds into it. */
class ShiftedVideo extends Wrapped {
	constructor( video, offset ) {
		super( video, offset );
		[ 'play', 'playing', 'pause', 'ended', 'seeked', 'timeupdate', 'loadedmetadata', 'error' ].forEach( ( type ) =>
			video.addEventListener( type, () => {
				this.error = video.error;
				this.emit( type );
			} )
		);
		// Start at the transcribed part: at once when the metadata is already read
		// (mountVideo waits for it), else when it is.
		if ( video.readyState >= 1 ) {
			if ( video.currentTime < offset ) {
				video.currentTime = offset;
			}
		} else {
			video.addEventListener( 'loadedmetadata', () => video.currentTime < offset && ( video.currentTime = offset ), { once: true } );
		}
	}

	get currentTime() {
		return Math.max( 0, this.el.currentTime - this.offset );
	}

	set currentTime( t ) {
		this.el.currentTime = Number( t ) + this.offset;
	}

	get paused() {
		return this.el.paused;
	}

	get ended() {
		return this.el.ended;
	}

	get duration() {
		return Math.max( 0, ( this.el.duration || 0 ) - this.offset );
	}

	play() {
		return this.el.play();
	}

	pause() {
		this.el.pause();
	}
}

/** YouTube's player, as a media element. */
export class YouTubeMedia extends Wrapped {
	constructor( wrap, player, offset ) {
		super( wrap, offset );
		this.player = player;
		this.isPaused = true;
		this.isEnded = false;
		this.timer = 0;
	}

	get currentTime() {
		return Math.max( 0, ( this.player.getCurrentTime?.() ?? 0 ) - this.offset );
	}

	set currentTime( t ) {
		this.player.seekTo( Number( t ) + this.offset, true );
		this.emit( 'seeked' );
		this.emit( 'timeupdate' );
	}

	get paused() {
		return this.isPaused;
	}

	get ended() {
		return this.isEnded;
	}

	get duration() {
		return Math.max( 0, ( this.player.getDuration?.() ?? 0 ) - this.offset );
	}

	play() {
		this.player.playVideo();
		return Promise.resolve();
	}

	pause() {
		this.player.pauseVideo();
	}

	/** The player left the page (a Search or Playlist widget opened another): stop it and everything following it. */
	gone() {
		clearInterval( this.timer );
		this.timer = 0;
		try {
			this.player.destroy?.();
		} catch {}
		if ( ! this.isPaused ) {
			this.isPaused = true;
			this.emit( 'pause' );
		}
	}

	/**
	 * YouTube's `onStateChange`: 1 playing, 2 paused, 0 ended (3 buffering, 5 cued: no change).
	 *
	 * @param {number} state The player's state.
	 */
	state( state ) {
		if ( state === 1 ) {
			this.isPaused = false;
			this.isEnded = false;
			this.emit( 'play' );
			this.emit( 'playing' );
			clearInterval( this.timer );
			this.timer = setInterval( () => {
				if ( ! this.el.isConnected ) {
					this.gone();
					return;
				}
				this.emit( 'timeupdate' );
			}, TICK_MS );
		} else if ( state === 2 || state === 0 ) {
			this.isPaused = true;
			this.isEnded = state === 0;
			clearInterval( this.timer );
			this.timer = 0;
			this.emit( state === 0 ? 'ended' : 'pause' );
		}
	}
}

/**
 * Show a transcription's video in place of its audio element.
 *
 * @param {HTMLMediaElement} audio   The widget's audio element (left in place, unused, when the video shows).
 * @param {Object}           video   `/widgets/player/source`'s `video`.
 * @param {Object}           [opts]
 * @param {number}           [opts.start] Second of the transcript to start at.
 * @return {Promise<{media: Object, element: HTMLElement}|null>} What plays, or null to keep the audio.
 */
export async function mountVideo( audio, video, { start = 0 } = {} ) {
	const offset = Math.max( 0, Number( video?.offset ) || 0 );
	if ( video?.kind === 'file' && video.url ) {
		const el = document.createElement( 'video' );
		if ( video.mime && el.canPlayType( video.mime ) === '' ) {
			return null; // A container this browser doesn't play (such as .mov or .mkv in Chrome): the audio plays.
		}
		el.className = `${ audio.className } vocalstack-player__video`;
		el.controls = true;
		el.playsInline = true;
		el.preload = 'metadata';
		el.dataset.part = 'media';
		el.src = video.url;
		// Shown only once the browser has read it: a video it can't play (an HLS
		// recording outside Safari, a codec it lacks) keeps the audio instead.
		const readable = await new Promise( ( resolve ) => {
			el.addEventListener( 'loadedmetadata', () => resolve( true ), { once: true } );
			el.addEventListener( 'error', () => resolve( false ), { once: true } );
			setTimeout( () => resolve( false ), LOAD_MS );
		} );
		if ( ! readable || ! audio.isConnected ) {
			// Unreadable, or the player left the page meanwhile: nothing of this video stays loading.
			el.removeAttribute( 'src' );
			el.load?.();
			return null;
		}
		audio.replaceWith( el );
		return { media: offset ? new ShiftedVideo( el, offset ) : el, element: el };
	}
	if ( video?.kind === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test( video.id ?? '' ) ) {
		const wrap = document.createElement( 'div' );
		wrap.className = 'vocalstack-player__video vocalstack-player__video--youtube';
		const holder = document.createElement( 'div' );
		wrap.appendChild( holder );
		audio.before( wrap );
		try {
			const YT = await loadYouTube();
			let media = null;
			await new Promise( ( resolve, reject ) => {
				const player = new YT.Player( holder, {
					host: YOUTUBE_HOST,
					videoId: video.id,
					playerVars: { playsinline: 1, rel: 0, start: Math.floor( offset + Math.max( 0, start ) ) },
					events: {
						onReady: () => {
							media = new YouTubeMedia( wrap, player, offset );
							setTimeout( resolve, REFUSAL_MS );
						},
						onStateChange: ( event ) => media?.state( event.data ),
						// Embedding refused (101, 150) or the video gone: the audio plays instead.
						onError: () => reject( new Error( 'unavailable' ) ),
					},
				} );
				setTimeout( () => reject( new Error( 'timeout' ) ), LOAD_MS + REFUSAL_MS );
			} );
			if ( ! audio.isConnected ) {
				media.gone();
				return null;
			}
			audio.hidden = true;
			return { media, element: wrap };
		} catch {
			try {
				window.YT?.get?.( holder.id )?.destroy?.();
			} catch {}
			wrap.remove();
			return null;
		}
	}
	return null;
}
