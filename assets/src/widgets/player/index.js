/**
 * The player widget.
 *
 * - media: a Media Library file; its player and transcript are in the page.
 * - transcription: a VocalStack transcription; the audio URL (a media token,
 *   never the site's key) and transcript come from /widgets/player/source.
 * - broadcast: a public broadcast. While it is live, the transcript arrives
 *   over VocalStack's listener socket (and, on request, live audio); between
 *   transcriptions the broadcast's events socket says when the next one
 *   starts, and the last one plays meanwhile.
 */
import { __, sprintf } from '@wordpress/i18n';
import { api, boot, part, sleep, status } from '../shared/dom';
import TranscriptView from '../shared/transcript';
import LiveAudio, { supported as liveAudioSupported } from '../shared/live-audio';
import languages from './language';
import { voiceFormat } from '../shared/voice-queue';
import Background from '../shared/background';
import { unplayable } from '../shared/playable';
import { mountVideo } from './video';
import './player.scss';

boot( 'player', ( root, config ) => {
	const transcriptEl = part( root, 'transcript' );
	const view = transcriptEl ? new TranscriptView( transcriptEl, { timestamps: config.timestamps, speakers: config.speakers, live: config.source === 'broadcast', announce: config.source === 'broadcast' ? part( root, 'announce' ) : null } ) : null;
	const media = part( root, 'media' );

	if ( config.source === 'media' ) {
		// The transcript is server-rendered; only link it.
		if ( view && media && transcriptEl.querySelector( '[data-start]' ) ) {
			view.link( media );
			transcriptEl.classList.add( 'is-linked' );
		}
		// Another language needs the file's VocalStack transcription: a media token, asked for once.
		let token = null;
		languages( root, config, view, media, {
			token: async () => {
				token ??= api( config, 'widgets/player/source', { params: { ticket: config.ticket } } ).then( ( d ) => d.mediaToken || '' );
				return token;
			},
		} );
		return;
	}
	if ( config.source === 'transcription' ) {
		transcription( root, config, view, media );
	} else {
		broadcast( root, config, view, media );
	}
} );

async function transcription( root, config, view, audio ) {
	const line = part( root, 'status' );
	unplayable( audio, line );
	try {
		const data = await api( config, 'widgets/player/source', { params: { ticket: config.ticket } } );
		// Search and Playlist replace their player when another result opens: one
		// taken off the page meanwhile must not start playing where nobody sees it.
		if ( ! root.isConnected ) {
			return;
		}
		// Opened from a search hit: start at the line that was found.
		const start = parseFloat( root.dataset.vocalstackStart ?? '' );
		// "Show the video": the transcription's picture, where it has one this browser can show.
		const shown = config.video !== false && data.video ? await mountVideo( audio, data.video, { start: Number.isFinite( start ) ? start : 0, audioUrl: data.audioUrl } ) : null;
		const media = shown?.media ?? audio;
		if ( ! root.isConnected ) {
			shown?.media?.pause?.();
			return;
		}
		if ( shown ) {
			if ( shown.element.tagName === 'VIDEO' ) {
				unplayable( shown.element, line );
			}
		} else {
			media.src = data.audioUrl;
			media.preload = 'metadata';
			media.hidden = false;
		}
		// A YouTube video starts at the line itself (its player was told where); a
		// video file is already read (mountVideo waited for it): go there now.
		if ( Number.isFinite( start ) && shown?.element.tagName === 'VIDEO' ) {
			media.currentTime = start;
			media.play?.().catch( () => {} );
		} else if ( Number.isFinite( start ) && ! shown ) {
			media.addEventListener(
				'loadedmetadata',
				() => {
					if ( ! root.isConnected ) {
						return;
					}
					media.currentTime = start;
					media.play?.().catch( () => {} );
				},
				{ once: true }
			);
			media.load();
		}
		if ( view ) {
			view.set( data.sentences );
			view.link( media );
		}
		line.hidden = true;
		languages( root, config, view, media, { token: () => data.mediaToken || '' } );
	} catch ( error ) {
		status( line, error.message, true );
	}
}

/**
 * Follow a public broadcast.
 *
 * @param {HTMLElement}      root   Widget root.
 * @param {Object}           config Widget configuration.
 * @param {TranscriptView}   view   The transcript, if shown.
 * @param {HTMLMediaElement} media  The player for finished transcriptions.
 */
async function broadcast( root, config, view, media ) {
	const line = part( root, 'status' );
	const live = part( root, 'live' );
	const listen = part( root, 'listen' );
	const share = part( root, 'share' );
	const bedToggle = part( root, 'background' );
	unplayable( media, line );
	let source;
	try {
		source = await api( config, 'widgets/player/source', { params: { ticket: config.ticket } } );
	} catch ( error ) {
		status( line, error.message, true );
		return;
	}
	if ( source.shareUrl ) {
		share.href = source.shareUrl;
		share.hidden = false;
		live.hidden = false;
	}

	let listener = null;
	let audio = null;
	let isLive = false;
	let liveId = null;
	// The just-ended live recording took over the player (showRecording): it is what is read and translated.
	let recordingShown = false;
	// The spoken translation was on when the broadcast ended: it comes back on with the next recording.
	let keepVoice = false;
	// Live sentences as they came (with their segment seqs), and segment translations by seq.
	const raw = new Map();
	const segmentTranslations = new Map();
	let lc = null;
	// The original background under the spoken translation, and whether this listener wants it.
	let bed = null;
	let bedWanted = true;
	// Live: the line a listener picked that has no voice yet, and the lines asked for already.
	let wanted = null;
	const askedVoice = new Set();

	/** The voiced language being heard live, or ''. */
	const voicedLang = () => ( isLive && lc?.lang() && lc.voiced( lc.lang() ) ? lc.lang() : '' );

	const showBedToggle = () => {
		if ( bedToggle ) {
			bedToggle.hidden = ! voicedLang();
			bedToggle.setAttribute( 'aria-pressed', String( bedWanted ) );
		}
	};

	/** A live sentence's text in the listener's language, once every segment of it is translated. */
	const shown = ( s ) => {
		const lang = lc?.lang();
		if ( ! lang ) {
			return s;
		}
		const own = s.translations?.[ lang ];
		if ( own ) {
			return { ...s, text: own };
		}
		const parts = ( s.seqs || [] ).map( ( seq ) => segmentTranslations.get( seq )?.[ lang ] );
		return parts.length && parts.every( Boolean ) ? { ...s, text: parts.join( ' ' ) } : s;
	};
	const upsertLive = ( s ) => {
		const id = s.sentenceId ?? s.id;
		raw.set( id, s );
		view?.upsert( shown( s ) );
	};
	const rerenderLive = () => raw.forEach( ( s ) => view?.upsert( shown( s ) ) );

	/** Stop the original live audio, if it plays (the translation's voice takes over). */
	const stopLiveAudio = () => {
		if ( ! audio ) {
			return;
		}
		audio.stop();
		audio = null;
		listener?.send( { type: 'subscribe.update', audio: false } );
		listen.setAttribute( 'aria-pressed', 'false' );
		listen.textContent = __( 'Listen live', 'vocalstack' );
	};

	/**
	 * A listener picked a line while hearing a voice live: play it if it was
	 * spoken, else ask VocalStack to speak it next (once per line, after a moment).
	 *
	 * @param {number|null} id Sentence id.
	 */
	const pickLive = ( id ) => {
		if ( id === null || ! lc ) {
			return;
		}
		// Hearing a line's translation replaces hearing the original live audio.
		stopLiveAudio();
		bed?.start();
		if ( lc.queue.has( id ) ) {
			wanted = null;
			lc.queue.playFrom( id );
			return;
		}
		wanted = id;
		status( lc.line, __( 'Getting that line…', 'vocalstack' ) );
		if ( ! askedVoice.has( id ) ) {
			askedVoice.add( id );
			setTimeout( () => {
				if ( isLive && wanted === id && ! lc.queue.has( id ) ) {
					listener?.send( { type: 'subscribe.update', voiceFromSentenceId: id } );
				}
			}, 1200 );
		}
	};

	/** The listener chose a language while the broadcast is live. */
	const liveLanguage = ( lang ) => {
		listener?.send( { type: 'subscribe.update', lang: lang || null } );
		rerenderLive();
		lc.queue.stop();
		// The voice stopped: so does what played under it, until a line is read in the new language.
		bed?.hush();
		wanted = null;
		const voiced = Boolean( lang && lc.voiced( lang ) );
		// The background is asked for only with a voiced language set.
		if ( lang ) {
			listener?.send( { type: 'subscribe.update', background: voiced && bedWanted } );
		}
		if ( ! voiced ) {
			bed?.clear();
		}
		showBedToggle();
		if ( view ) {
			if ( voiced && media ) {
				view.link( media );
			}
			view.onPick = voiced ? pickLive : null;
		}
		if ( voiced ) {
			lc.queue.live();
			lc.speak.hidden = false;
			lc.speak.textContent = __( 'Listen', 'vocalstack' );
			lc.speak.setAttribute( 'aria-pressed', 'false' );
			status( lc.line, sprintf( /* translators: %s: language name */ __( 'Press Listen to hear it in %s.', 'vocalstack' ), lc.name() ) );
		} else {
			lc.speak.hidden = true;
			status( lc.line, lang ? sprintf( /* translators: %s: language name */ __( 'Reading in %s.', 'vocalstack' ), lc.name() ) : '' );
		}
	};

	const showLast = () => {
		isLive = false;
		recordingShown = false;
		live.querySelector( '.vocalstack-player__badge' )?.setAttribute( 'hidden', '' );
		listen.hidden = true;
		if ( view ) {
			// A finished transcription reads from its start; only a live one follows the end.
			view.options.live = false;
		}
		if ( source.last?.transcriptionId ) {
			status( line, source.last.title ? `${ __( 'Last broadcast:', 'vocalstack' ) } ${ source.last.title }` : __( 'Not live right now. Here is the last broadcast.', 'vocalstack' ) );
			media.src = source.last.audioUrl;
			media.hidden = false;
			loadBacklog( source.last.transcriptionId );
		} else {
			status( line, __( 'Not live right now. The transcript appears here when the broadcast starts.', 'vocalstack' ) );
		}
	};

	const loadBacklog = async ( transcriptionId, after = 0 ) => {
		if ( ! view ) {
			return 0;
		}
		try {
			const data = await api( config, 'widgets/player/transcript', { params: { ticket: config.ticket, transcription: transcriptionId, after, lang: isLive ? lc?.lang() || '' : '' } } );
			if ( isLive ) {
				data.sentences.forEach( ( s ) => upsertLive( s ) );
			} else if ( ! after ) {
				view.set( data.sentences );
			} else {
				data.sentences.forEach( ( s ) => view.upsert( s ) );
			}
			if ( ! after && media.src ) {
				view.link( media );
			}
			return data.lastSeq;
		} catch {
			return 0;
		}
	};

	const goLive = ( transcriptionId ) => {
		// A listener hearing the spoken translation keeps hearing it in the broadcast's next recording.
		const voiceWasOn = Boolean( lc?.queue.playing ) || keepVoice;
		keepVoice = false;
		isLive = true;
		liveId = transcriptionId;
		recordingShown = false;
		raw.clear();
		segmentTranslations.clear();
		listener?.close();
		audio?.stop();
		audio = null;
		bed?.stop();
		bed = new Background( { ask: ( fromS ) => listener?.send( { type: 'subscribe.update', backgroundFromS: fromS } ) } );
		wanted = null;
		askedVoice.clear();
		media.pause();
		media.hidden = true;
		media.removeAttribute( 'src' );
		if ( view ) {
			view.options.live = true;
		}
		view?.set( [] );
		live.hidden = false;
		live.querySelector( '.vocalstack-player__badge' )?.removeAttribute( 'hidden' );
		status( line, __( 'Live now. The transcript follows as it is spoken.', 'vocalstack' ) );
		listen.hidden = ! liveAudioSupported();
		listen.setAttribute( 'aria-pressed', 'false' );
		listen.textContent = __( 'Listen live', 'vocalstack' );
		const endLive = () => {
			isLive = false;
			view?.setDraft( '' );
			status( line, __( 'The broadcast has ended.', 'vocalstack' ) );
			listen.hidden = true;
			audio?.stop();
			audio = null;
			bed?.stop();
			bed = null;
			showBedToggle();
		};
		listener = subscribe( config, source, transcriptionId, lc?.lang() || '', {
			ready: ( frame ) => {
				if ( ( frame.sealed || [] ).some( wholeRecording ) ) {
					// Sealed tracks are named only once the recording has ended: the
					// `recording.state` that said so may have been missed while reconnecting.
					endLive();
					showRecording( transcriptionId );
					return Promise.resolve();
				}
				return loadBacklog( transcriptionId );
			},
			sentence: ( s ) => upsertLive( s ),
			lines: ( frame ) => {
				// Lines already said, newly translated into the listener's language.
				( frame.items || [] ).forEach( ( item ) => {
					const s = raw.get( item.sentenceId );
					if ( s && typeof item.text === 'string' ) {
						s.translations = { ...s.translations, [ frame.lang ]: item.text };
						if ( frame.lang === lc?.lang() ) {
							view?.upsert( shown( s ) );
						}
					}
				} );
			},
			voiceStatus: ( frame ) => {
				if ( frame.state === 'done' && lc && frame.lang === lc.lang() && typeof frame.sentenceId === 'number' ) {
					lc.queue.close( frame.sentenceId );
				}
			},
			background: ( frame ) => bed?.piece( frame ),
			backgroundParts: ( frame ) => bed?.parts( frame ),
			media: ( frame ) => {
				if ( ! isLive && frame.state === 'sealed' && wholeRecording( frame.kind ) ) {
					showRecording( transcriptionId );
				}
			},
			translated: ( frame ) => {
				segmentTranslations.set( frame.seq, { ...segmentTranslations.get( frame.seq ), ...frame.translations } );
				raw.forEach( ( s ) => {
					if ( ( s.seqs || [] ).includes( frame.seq ) ) {
						view?.upsert( shown( s ) );
					}
				} );
			},
			voice: ( frame ) => {
				const src = lc && frame.lang === lc.lang() ? voiceSource( config, frame ) : '';
				if ( src ) {
					lc.queue.push( { id: frame.sentenceId, src, part: frame.part, more: frame.more } );
					if ( wanted === frame.sentenceId ) {
						wanted = null;
						lc.queue.playFrom( frame.sentenceId );
					}
				}
			},
			draft: ( text ) => view?.setDraft( text ),
			audio: ( bytes ) => audio?.push( bytes ),
			ended: endLive,
		} );
		// A new recording numbers its lines from 0 again: the last one's clips must
		// not stand for them (VoiceQueue drops a clip it already holds).
		if ( lc ) {
			lc.queue.live();
			const voiced = Boolean( voicedLang() );
			if ( view ) {
				// A click on a line asks for its voice live (not the finished recording's handler).
				if ( voiced && media ) {
					view.link( media );
				}
				view.onPick = voiced ? pickLive : null;
			}
			if ( voiced ) {
				listener.send( { type: 'subscribe.update', background: bedWanted } );
				if ( voiceWasOn ) {
					lc.queue.resume();
				}
			}
			showBedToggle();
		}
	};

	/**
	 * The recording just ended is stored whole (`recording.media` sealed): play
	 * it, with its transcript, in place of the live view.
	 *
	 * @param {string} transcriptionId The transcription.
	 */
	const showRecording = ( transcriptionId ) => {
		if ( isLive || liveId !== transcriptionId ) {
			return;
		}
		keepVoice = Boolean( lc?.queue.playing );
		listener?.close();
		listener = null;
		recordingShown = true;
		if ( view ) {
			view.options.live = false;
			view.onPick = null;
		}
		media.src = `${ config.api }/v1/transcriptions/${ encodeURIComponent( transcriptionId ) }/audio?kind=delivery&format=mp3`;
		media.hidden = false;
		status( line, __( 'The broadcast has ended. Here is the recording.', 'vocalstack' ) );
		// The recording is read in the original; a listener who chose a language gets
		// it again, now from the finished recording (its translation and voice).
		loadBacklog( transcriptionId ).then( () => lc?.again() );
	};

	lc = languages( root, config, view, media, {
		transcription: () => ( isLive || recordingShown ? liveId : source.last?.transcriptionId ) || '',
		isLive: () => isLive,
		live: liveLanguage,
		// The background plays only under the voice: paused or ended, it stops too.
		voiceState: ( state ) => {
			if ( state === 'paused' || state === 'ended' ) {
				bed?.hush();
			}
			if ( state === 'paused' ) {
				keepVoice = false;
			}
		},
		// The background follows the line being read.
		spoken: ( id ) => {
			const s = id === null ? null : raw.get( id );
			if ( s && isLive && voicedLang() ) {
				// The page was clicked to play the voice, so the background may start too.
				bed?.start();
				bed?.align( s.start );
			}
		},
	} );
	bedToggle?.addEventListener( 'click', () => {
		bedWanted = ! bedWanted;
		bed?.setEnabled( bedWanted );
		if ( bedWanted ) {
			bed?.start();
		}
		listener?.send( { type: 'subscribe.update', background: Boolean( voicedLang() ) && bedWanted } );
		showBedToggle();
	} );
	lc?.speak.addEventListener( 'click', () => {
		// A click that resumes the voice lets the background's audio start (the
		// queue handled the click first: `playing` is what it does now).
		if ( isLive && voicedLang() && lc?.queue.playing ) {
			bed?.start();
		}
		// Hearing the translation replaces hearing the original live audio.
		if ( isLive ) {
			stopLiveAudio();
		}
	} );

	listen.addEventListener( 'click', async () => {
		if ( audio ) {
			audio.stop();
			audio = null;
			listener?.send( { type: 'subscribe.update', audio: false } );
			listen.setAttribute( 'aria-pressed', 'false' );
			listen.textContent = __( 'Listen live', 'vocalstack' );
			return;
		}
		// The original live audio replaces the spoken translation, and already holds
		// the music and room sound: pause the voice (its pause hushes the background),
		// and forget a line asked for, so its voice doesn't start over the audio.
		wanted = null;
		if ( lc?.queue.playing ) {
			lc.queue.pause();
		}
		bed?.hush();
		audio = new LiveAudio();
		try {
			await audio.start();
		} catch {
			audio = null;
			status( line, __( 'This browser can’t play the live audio. The transcript still follows.', 'vocalstack' ), true );
			return;
		}
		listener?.send( { type: 'subscribe.update', audio: true } );
		listen.setAttribute( 'aria-pressed', 'true' );
		listen.textContent = __( 'Stop listening', 'vocalstack' );
	} );

	if ( source.live?.transcriptionId && [ 'live', 'paused', 'pending' ].includes( source.live.state ) ) {
		goLive( source.live.transcriptionId );
	} else {
		showLast();
	}

	// Transcriptions start and end on the broadcast: follow them.
	reconnecting( `${ config.socket }/v1/broadcasts/${ encodeURIComponent( source.broadcastId ) }/events`, {
		message: ( frame ) => {
			// The socket repeats the live one's `transcription.started` on every open
			// (page load, reconnect): following it again would cut off what is being heard.
			if ( frame.type === 'transcription.started' && frame.transcriptionId && ! ( isLive && frame.transcriptionId === liveId ) ) {
				goLive( frame.transcriptionId );
			}
		},
	} );
}

/**
 * The listener socket for one transcription.
 *
 * @param {Object} config          Widget configuration.
 * @param {Object} source          The broadcast.
 * @param {string} transcriptionId Transcription.
 * @param {string} lang            The listener's language, or ''.
 * @param {Object} on              Handlers: ready, sentence, draft, audio, ended.
 * @return {{close: Function, send: Function}} Controls.
 */
function subscribe( config, source, transcriptionId, lang, on ) {
	let lastSeq = 0;
	let wantsAudio = false;
	let wantsBackground = false;
	let wantsLang = lang;
	// The listener's language rides on the address too, so a reconnect keeps it.
	const address = () => `${ config.socket }/v1/transcriptions/${ encodeURIComponent( transcriptionId ) }/subscribe?role=listener${ wantsLang ? `&lang=${ encodeURIComponent( wantsLang ) }` : '' }`;
	const url = address;
	const socket = reconnecting( url, {
		message: async ( frame ) => {
			switch ( frame.type ) {
				case 'subscribe.ready':
					lastSeq = frame.lastSeq || 0;
					await on.ready( frame );
					if ( wantsAudio ) {
						socket.send( { type: 'subscribe.update', audio: true } );
					}
					if ( wantsBackground ) {
						socket.send( { type: 'subscribe.update', background: true } );
					}
					break;
				case 'subscribe.gap':
					lastSeq = 0;
					await on.ready( {} );
					break;
				case 'transcript.sentence':
					on.sentence( frame.sentence );
					break;
				case 'transcript.committed':
					// Sentences carry the text; committed segments only move the cursor.
					lastSeq = Math.max( lastSeq, frame.segment?.seq || 0 );
					break;
				case 'transcript.draft':
					on.draft( ( frame.segments || [] ).map( ( s ) => s.text ).join( ' ' ) );
					break;
				case 'transcript.translated':
					on.translated?.( frame );
					break;
				case 'transcript.voice':
					on.voice?.( frame );
					break;
				case 'transcript.voiceStatus':
					on.voiceStatus?.( frame );
					break;
				case 'translation.lines':
					on.lines?.( frame );
					break;
				case 'transcript.background':
					on.background?.( frame );
					break;
				case 'recording.backgroundParts':
					on.backgroundParts?.( frame );
					break;
				case 'recording.media':
					on.media?.( frame );
					break;
				case 'recording.state':
					if ( [ 'ended', 'finalized' ].includes( frame.state ) ) {
						on.ended();
					}
					break;
			}
		},
		binary: ( data ) => on.audio( data ),
	} );
	return {
		close: () => socket.close(),
		send: ( frame ) => {
			if ( frame.type === 'subscribe.update' && 'audio' in frame ) {
				wantsAudio = frame.audio;
			}
			if ( frame.type === 'subscribe.update' && 'lang' in frame ) {
				wantsLang = frame.lang || '';
			}
			if ( frame.type === 'subscribe.update' && 'background' in frame ) {
				wantsBackground = Boolean( frame.background );
			}
			socket.send( frame );
		},
	};
}

/**
 * A WebSocket that reopens with backoff (1 s, 2 s, 4 s … 30 s) until closed.
 *
 * @param {string} url Socket URL.
 * @param {Object} on  `message(frame)` for JSON frames, `binary(ArrayBuffer)`.
 * @return {{close: Function, send: Function}} Controls.
 */
function reconnecting( url, on ) {
	let socket = null;
	let closed = false;
	let attempt = 0;
	const open = () => {
		socket = new window.WebSocket( typeof url === 'function' ? url() : url );
		socket.binaryType = 'arraybuffer';
		socket.addEventListener( 'open', () => {
			attempt = 0;
		} );
		socket.addEventListener( 'message', ( event ) => {
			if ( typeof event.data !== 'string' ) {
				on.binary?.( event.data );
				return;
			}
			try {
				on.message( JSON.parse( event.data ) );
			} catch {}
		} );
		socket.addEventListener( 'close', async () => {
			if ( closed ) {
				return;
			}
			await sleep( Math.min( 30000, 1000 * 2 ** attempt++ ) );
			if ( ! closed ) {
				open();
			}
		} );
	};
	open();
	return {
		close: () => {
			closed = true;
			socket?.close();
		},
		send: ( frame ) => {
			if ( socket?.readyState === window.WebSocket.OPEN ) {
				socket.send( JSON.stringify( frame ) );
			}
		},
	};
}

/** Whether a stored track's name is the whole recording (`recording.media`, `subscribe.ready.sealed`). */
function wholeRecording( kind ) {
	return kind === 'delivery' || kind === 'delivery_mp3';
}

/**
 * Where to play a `transcript.voice` clip: the storage link this browser can
 * play (no credential, no work for the API), else the API's, else the clip
 * itself; '' when the frame has none.
 *
 * @param {Object} config The widget's configuration.
 * @param {Object} frame  The frame.
 */
export function voiceSource( config, frame ) {
	const format = voiceFormat();
	const direct = format === 'caf' ? frame.cafUrl : frame.oggUrl;
	if ( direct ) {
		return direct;
	}
	if ( frame.url ) {
		return `${ config.api }${ frame.url }${ frame.url.includes( '?' ) ? '&' : '?' }format=${ format }`;
	}
	return frame.audio ? `data:audio/ogg;base64,${ frame.audio }` : '';
}
