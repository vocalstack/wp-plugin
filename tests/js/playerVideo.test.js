/**
 * "Show the video": a video file or YouTube's player in place of the audio,
 * on the transcript's clock.
 */
import { mountVideo, YouTubeMedia } from '../../assets/src/widgets/player/video';

// A video element the browser reads at once (mountVideo waits for its metadata).
const readable = () => {
	const created = document.createElement.bind( document );
	return jest.spyOn( document, 'createElement' ).mockImplementation( ( tag ) => {
		const el = created( tag );
		if ( tag === 'video' ) {
			setTimeout( () => el.dispatchEvent( new window.Event( 'loadedmetadata' ) ), 0 );
		}
		return el;
	} );
};

afterEach( () => jest.restoreAllMocks() );

const audioEl = () => {
	document.body.innerHTML = '<div id="r"><audio class="vocalstack-player__media" data-part="media"></audio></div>';
	return document.querySelector( 'audio' );
};

describe( 'mountVideo with a file', () => {
	it( 'puts a video in place of the audio', async () => {
		window.HTMLMediaElement.prototype.canPlayType = () => 'maybe';
		readable();
		const audio = audioEl();
		const shown = await mountVideo( audio, { kind: 'file', url: 'https://api.example/v.mp4', mime: 'video/mp4', offset: 0 } );
		expect( shown.element.tagName ).toBe( 'VIDEO' );
		expect( shown.media ).toBe( shown.element );
		expect( document.querySelector( 'audio' ) ).toBeNull();
		expect( shown.element.dataset.part ).toBe( 'media' );
		expect( shown.element.getAttribute( 'src' ) ).toBe( 'https://api.example/v.mp4' );
	} );

	it( 'keeps the audio for a format this browser does not play', async () => {
		window.HTMLMediaElement.prototype.canPlayType = () => '';
		const audio = audioEl();
		expect( await mountVideo( audio, { kind: 'file', url: 'https://api.example/v.mov', mime: 'video/quicktime' } ) ).toBeNull();
		expect( document.querySelector( 'audio' ) ).toBe( audio );
	} );

	it( 'counts the transcript from where it was transcribed', async () => {
		window.HTMLMediaElement.prototype.canPlayType = () => 'maybe';
		readable();
		const shown = await mountVideo( audioEl(), { kind: 'file', url: 'https://api.example/v.mp4', mime: 'video/mp4', offset: 60 } );
		const video = shown.element;
		Object.defineProperty( video, 'currentTime', { value: 75, writable: true } );
		expect( shown.media.currentTime ).toBe( 15 );
		shown.media.currentTime = 5;
		expect( video.currentTime ).toBe( 65 );
		expect( shown.media.tagName ).toBe( 'VIDEO' );
	} );
} );

describe( 'YouTubeMedia', () => {
	const fake = () => {
		const calls = [];
		let time = 0;
		return {
			calls,
			setTime: ( t ) => ( time = t ),
			getCurrentTime: () => time,
			getDuration: () => 300,
			seekTo: ( t ) => calls.push( [ 'seek', t ] ),
			playVideo: () => calls.push( [ 'play' ] ),
			pauseVideo: () => calls.push( [ 'pause' ] ),
		};
	};

	it( 'reads and seeks on the transcript clock, and reports play, pause and end', () => {
		jest.useFakeTimers();
		const player = fake();
		const wrap = document.createElement( 'div' );
		document.body.appendChild( wrap ); // On the page: a player taken off it stops.
		const media = new YouTubeMedia( wrap, player, 30 );
		const heard = [];
		[ 'play', 'pause', 'ended', 'seeked', 'timeupdate' ].forEach( ( t ) => media.addEventListener( t, () => heard.push( t ) ) );
		player.setTime( 42 );
		expect( media.currentTime ).toBe( 12 );
		expect( media.duration ).toBe( 270 );
		media.currentTime = 3;
		expect( player.calls ).toContainEqual( [ 'seek', 33 ] );
		expect( media.paused ).toBe( true );
		media.state( 1 );
		expect( media.paused ).toBe( false );
		jest.advanceTimersByTime( 600 );
		media.state( 2 );
		media.state( 0 );
		expect( media.ended ).toBe( true );
		expect( heard.filter( ( t ) => t === 'timeupdate' ).length ).toBeGreaterThanOrEqual( 3 );
		expect( heard ).toEqual( expect.arrayContaining( [ 'seeked', 'play', 'pause', 'ended' ] ) );
		media.hidden = true;
		expect( wrap.hidden ).toBe( true );
		jest.useRealTimers();
	} );

	it( 'mounts YouTube’s player, or keeps the audio when it fails', async () => {
		const made = [];
		window.YT = {
			Player: class {
				constructor( el, opts ) {
					made.push( opts );
					setTimeout( () => ( opts.videoId === 'BADBADBADBA' ? opts.events.onError( { data: 150 } ) : opts.events.onReady() ), 0 );
				}
			},
		};
		const audio = audioEl();
		const shown = await mountVideo( audio, { kind: 'youtube', id: '1D8URFzXlmk', offset: 10 }, { start: 5 } );
		expect( shown.media ).toBeInstanceOf( YouTubeMedia );
		expect( made[ 0 ].host ).toBe( 'https://www.youtube-nocookie.com' );
		expect( made[ 0 ].playerVars.start ).toBe( 15 );
		expect( audio.hidden ).toBe( true );

		const other = audioEl();
		expect( await mountVideo( other, { kind: 'youtube', id: 'BADBADBADBA' } ) ).toBeNull();
		expect( document.querySelector( '.vocalstack-player__video' ) ).toBeNull();
		expect( other.hidden ).toBe( false );
		delete window.YT;
	} );
} );

describe( 'a video transcribed from a later point', () => {
	it( 'starts at the transcribed part once mounted (its metadata already read)', async () => {
		window.HTMLMediaElement.prototype.canPlayType = () => 'maybe';
		const created = document.createElement.bind( document );
		let video = null;
		jest.spyOn( document, 'createElement' ).mockImplementation( ( tag ) => {
			const el = created( tag );
			if ( tag === 'video' ) {
				video = el;
				let t = 0;
				Object.defineProperty( el, 'currentTime', { get: () => t, set: ( v ) => ( t = v ) } );
				setTimeout( () => {
					Object.defineProperty( el, 'readyState', { value: 1 } );
					el.dispatchEvent( new window.Event( 'loadedmetadata' ) );
				}, 0 );
			}
			return el;
		} );
		const shown = await mountVideo( audioEl(), { kind: 'file', url: 'https://api.example/v.mp4', mime: 'video/mp4', offset: 60 } );
		expect( video.currentTime ).toBe( 60 );
		expect( shown.media.currentTime ).toBe( 0 );
		// A search hit at 42 s of the transcript.
		shown.media.currentTime = 42;
		expect( video.currentTime ).toBe( 102 );
	} );
} );
