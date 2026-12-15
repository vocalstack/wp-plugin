/**
 * Review findings on "Show the video": a YouTube player removed from the page
 * stops; a video the browser can't read keeps the audio; a YouTube video that
 * refuses embedding keeps the audio.
 */
import { mountVideo, YouTubeMedia } from '../../assets/src/widgets/player/video';

afterEach( () => {
	jest.useRealTimers();
	delete window.YT;
} );

test( 'a YouTube player taken off the page stops ticking and reports a pause', () => {
	jest.useFakeTimers();
	document.body.innerHTML = '<div id="stage"><div id="w"></div></div>';
	let destroyed = false;
	const media = new YouTubeMedia( document.getElementById( 'w' ), { getCurrentTime: () => 0, destroy: () => ( destroyed = true ) }, 0 );
	let ticks = 0;
	let paused = 0;
	media.addEventListener( 'timeupdate', () => ticks++ );
	media.addEventListener( 'pause', () => paused++ );
	media.state( 1 );
	jest.advanceTimersByTime( 1000 );
	document.getElementById( 'stage' ).innerHTML = ''; // Search opened another result.
	const before = ticks;
	jest.advanceTimersByTime( 60000 );
	expect( ticks - before ).toBe( 0 );
	expect( media.paused ).toBe( true );
	expect( paused ).toBe( 1 );
	expect( destroyed ).toBe( true );
} );

test( 'a video file the browser cannot read keeps the audio', async () => {
	window.HTMLMediaElement.prototype.canPlayType = () => 'maybe';
	window.HTMLMediaElement.prototype.load = () => {};
	document.body.innerHTML = '<audio data-part="media"></audio>';
	const audio = document.querySelector( 'audio' );
	const created = document.createElement.bind( document );
	jest.spyOn( document, 'createElement' ).mockImplementation( ( tag ) => {
		const el = created( tag );
		if ( tag === 'video' ) {
			setTimeout( () => el.dispatchEvent( new window.Event( 'error' ) ), 0 );
		}
		return el;
	} );
	expect( await mountVideo( audio, { kind: 'file', url: 'https://api.example/v', mime: '' } ) ).toBeNull();
	expect( document.querySelector( 'audio' ) ).toBe( audio );
	expect( document.querySelector( 'video' ) ).toBeNull();
	document.createElement.mockRestore();
} );

test( 'a YouTube video that refuses embedding just after it is ready keeps the audio', async () => {
	window.YT = {
		Player: class {
			constructor( el, opts ) {
				setTimeout( () => {
					opts.events.onReady();
					setTimeout( () => opts.events.onError( { data: 150 } ), 200 );
				}, 0 );
			}
		},
	};
	document.body.innerHTML = '<audio data-part="media"></audio>';
	const audio = document.querySelector( 'audio' );
	expect( await mountVideo( audio, { kind: 'youtube', id: '1D8URFzXlmk' } ) ).toBeNull();
	expect( audio.hidden ).toBe( false );
	expect( document.querySelector( '.vocalstack-player__video' ) ).toBeNull();
} );

test( 'a YouTube video refused when Play is pressed plays the audio instead, from the same place', async () => {
	let events = null;
	window.YT = {
		Player: class {
			constructor( el, opts ) {
				events = opts.events;
				this.getCurrentTime = () => 42;
				this.playVideo = () => events.onError( { data: 150 } );
				this.destroy = () => {};
				setTimeout( () => opts.events.onReady(), 0 );
			}
		},
	};
	window.HTMLMediaElement.prototype.play = () => Promise.resolve();
	document.body.innerHTML = '<div id="r"><audio data-part="media"></audio></div>';
	const audio = document.querySelector( 'audio' );
	const shown = await mountVideo( audio, { kind: 'youtube', id: '1D8URFzXlmk' }, { audioUrl: 'https://api.example/a.mp3' } );
	expect( audio.hidden ).toBe( true );
	shown.media.play(); // YouTube refuses now.
	expect( document.querySelector( '.vocalstack-player__video' ) ).toBeNull();
	expect( audio.hidden ).toBe( false );
	expect( audio.getAttribute( 'src' ) ).toBe( 'https://api.example/a.mp3' );
	// What follows the player (the transcript, the language menu) now follows the audio.
	audio.dispatchEvent( new window.Event( 'loadedmetadata' ) );
	expect( audio.currentTime ).toBe( 42 );
	let heard = 0;
	shown.media.addEventListener( 'timeupdate', () => heard++ );
	audio.dispatchEvent( new window.Event( 'timeupdate' ) );
	expect( heard ).toBe( 1 );
	expect( shown.media.currentTime ).toBe( 42 );
} );
