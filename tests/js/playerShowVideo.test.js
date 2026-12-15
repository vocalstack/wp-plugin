/**
 * The Player for a VocalStack transcription with a picture: "Show the video"
 * on shows it (here YouTube's player), off plays VocalStack's audio.
 */
const R = '../../assets/src/widgets';
let init;
jest.mock( '../../assets/src/widgets/shared/dom', () => ( {
	boot: ( type, fn ) => { init = fn; },
	part: ( root, name ) => root.querySelector( `[data-part="${ name }"]` ),
	status: ( el, m ) => { if ( el ) el.textContent = m; },
	api: jest.fn(),
	sleep: () => new Promise( () => {} ),
} ) );
jest.mock( '../../assets/src/widgets/shared/transcript', () => class { constructor() { this.options = {}; } set() {} upsert() {} setDraft() {} link( m ) { globalThis.__linked = m; } highlightId() {} } );
jest.mock( '../../assets/src/widgets/shared/live-audio', () => ( { __esModule: true, default: class {}, supported: () => false } ) );
const bgs = [];
jest.mock( '../../assets/src/widgets/shared/background', () => ( { __esModule: true, default: class { constructor() { this.ctx = null; bgs.push( this ); } start() { this.ctx = this.ctx || 'ctx' + bgs.length; } hush() {} stop() { this.stopped = true; } clear() {} align() {} piece() {} parts() {} setEnabled() {} } } ) );
jest.mock( '../../assets/src/widgets/player/player.scss', () => ( {} ), { virtual: true } );


const tick = () => new Promise( ( r ) => setTimeout( r, 0 ) );

const page = () => {
	document.body.innerHTML = `<div id=r><p data-part=status></p><audio class="vocalstack-player__media" data-part=media hidden></audio><div data-part=transcript></div></div>`;
	return document.getElementById( 'r' );
};

beforeAll( () => {
	window.YT = {
		Player: class {
			constructor( el, opts ) {
				this.getCurrentTime = () => 0;
				setTimeout( () => opts.events.onReady(), 0 );
			}
		},
	};
	require( R + '/player/index.js' );
} );

const source = { kind: 'transcription', transcriptionId: 't1', audioUrl: 'https://api.example/a.mp3', mediaToken: 'm', sentences: [], video: { kind: 'youtube', id: '1D8URFzXlmk', offset: 0 } };

test( 'shows the YouTube video and the transcript follows it', async () => {
	const dom = require( '../../assets/src/widgets/shared/dom' );
	dom.api.mockResolvedValue( source );
	const root = page();
	init( root, { source: 'transcription', video: true, ticket: 'k', api: 'https://api.example' } );
	// The player is kept once YouTube has had a moment to refuse embedding.
	await new Promise( ( r ) => setTimeout( r, 1800 ) );
	expect( root.querySelector( '.vocalstack-player__video--youtube' ) ).not.toBeNull();
	expect( globalThis.__linked?.constructor.name ).toBe( 'YouTubeMedia' );
	expect( root.querySelector( 'audio' ).getAttribute( 'src' ) ).toBeNull();
} );

test( 'with Show the video off, plays the audio', async () => {
	const dom = require( '../../assets/src/widgets/shared/dom' );
	dom.api.mockResolvedValue( source );
	const root = page();
	init( root, { source: 'transcription', video: false, ticket: 'k', api: 'https://api.example' } );
	await tick();
	await tick();
	expect( root.querySelector( '.vocalstack-player__video' ) ).toBeNull();
	expect( root.querySelector( 'audio' ).getAttribute( 'src' ) ).toBe( 'https://api.example/a.mp3' );
	expect( root.querySelector( 'audio' ).hidden ).toBe( false );
} );
