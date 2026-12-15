/**
 * A Search or Playlist player taken off the page while it loads (another
 * result opened) never starts playing where nobody sees it.
 *
 * Adapted from the reproduction by the "Show the video" review (round 3).
 */
jest.setTimeout( 30000 );
/**
 * Search opens hit A (a stored video file); before its metadata is read the
 * visitor opens hit B (the stage is replaced). Does A's video play off-page?
 */
const P = '../../assets/src/widgets';
let init;
jest.mock( '../../assets/src/widgets/shared/dom', () => ( {
	boot: ( type, fn ) => { init = fn; },
	part: ( root, name ) => root.querySelector( `[data-part="${ name }"]` ),
	status: ( el, m ) => { if ( el ) el.textContent = m; },
	api: jest.fn(),
	sleep: () => new Promise( () => {} ),
} ) );
jest.mock( '../../assets/src/widgets/shared/transcript', () => class { set() {} link() {} highlightId() {} } );
jest.mock( '../../assets/src/widgets/shared/live-audio', () => ( { __esModule: true, default: class {}, supported: () => false } ) );
jest.mock( '../../assets/src/widgets/shared/background', () => ( { __esModule: true, default: class {} } ) );
jest.mock( '../../assets/src/widgets/player/player.scss', () => ( {} ), { virtual: true } );

const played = [];
beforeAll( () => {
	window.HTMLMediaElement.prototype.canPlayType = () => 'maybe';
	window.HTMLMediaElement.prototype.load = function () {
		setTimeout( () => this.dispatchEvent( new window.Event( 'loadedmetadata' ) ), 50 );
	};
	window.HTMLMediaElement.prototype.pause = () => {};
	window.HTMLMediaElement.prototype.play = function () {
		played.push( { tag: this.tagName, connected: this.isConnected, src: this.getAttribute( 'src' ) } );
		return Promise.resolve();
	};
	require( P + '/player/index.js' );
} );

const page = () => {
	document.body.innerHTML = `<div id=stage><div id=r data-vocalstack-start="12"><p data-part=status></p><audio class="vocalstack-player__media" data-part=media hidden></audio><div data-part=transcript></div></div></div>`;
	return document.getElementById( 'r' );
};

test( 'stored video: stage replaced while metadata loads', async () => {
	played.length = 0;
	const dom = require( P + '/shared/dom' );
	dom.api.mockResolvedValue( { audioUrl: 'https://api.example/a.mp3', mediaToken: 'm', sentences: [], video: { kind: 'file', url: 'https://api.example/v?kind=video', mime: 'video/mp4', offset: 0 } } );
	const created = document.createElement.bind( document );
	jest.spyOn( document, 'createElement' ).mockImplementation( ( tag ) => {
		const el = created( tag );
		if ( tag === 'video' ) {
			setTimeout( () => el.dispatchEvent( new window.Event( 'loadedmetadata' ) ), 1500 );
		}
		return el;
	} );
	init( page(), { source: 'transcription', video: true, ticket: 'k' } );
	await new Promise( ( r ) => setTimeout( r, 300 ) );
	document.getElementById( 'stage' ).innerHTML = '<p>hit B</p>'; // openPlayer for another hit
	await new Promise( ( r ) => setTimeout( r, 1600 ) );
	document.createElement.mockRestore();
	expect( played.filter( ( p ) => ! p.connected ) ).toEqual( [] );
} );

test( 'youtube: stage replaced before the player is ready -> falls back after timeout', async () => {
	played.length = 0;
	window.YT = { Player: class { constructor() { /* detached iframe: never ready */ } } };
	const dom = require( P + '/shared/dom' );
	dom.api.mockResolvedValue( { audioUrl: 'https://api.example/a.mp3', mediaToken: 'm', sentences: [], video: { kind: 'youtube', id: '1D8URFzXlmk', offset: 0 } } );
	init( page(), { source: 'transcription', video: true, ticket: 'k' } );
	await new Promise( ( r ) => setTimeout( r, 300 ) );
	document.getElementById( 'stage' ).innerHTML = '<p>hit B</p>';
	await new Promise( ( r ) => setTimeout( r, 12000 ) );
	expect( played.filter( ( p ) => ! p.connected ) ).toEqual( [] );
}, 20000 );

test( 'baseline (video off): stage replaced after source arrived', async () => {
	played.length = 0;
	const dom = require( P + '/shared/dom' );
	dom.api.mockResolvedValue( { audioUrl: 'https://api.example/a.mp3', mediaToken: 'm', sentences: [] } );
	init( page(), { source: 'transcription', video: false, ticket: 'k' } );
	await new Promise( ( r ) => setTimeout( r, 0 ) );
	await new Promise( ( r ) => setTimeout( r, 0 ) );
	document.getElementById( 'stage' ).innerHTML = '<p>hit B</p>';
	await new Promise( ( r ) => setTimeout( r, 200 ) );
	expect( played.filter( ( p ) => ! p.connected ) ).toEqual( [] );
} );
