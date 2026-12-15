/**
 * The live player when the broadcast's events socket opens again and repeats
 * the live recording's `transcription.started` (it does on every open): what
 * the listener was hearing carries on.
 *
 * Adapted from the reproduction by the 0.7.0 review (round 8).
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
jest.mock( '../../assets/src/widgets/shared/transcript', () => class { constructor() { this.options = {}; } set() {} upsert() {} setDraft() {} link() {} highlightId() {} } );
jest.mock( '../../assets/src/widgets/shared/live-audio', () => ( { __esModule: true, default: class {}, supported: () => false } ) );
const bgs = [];
jest.mock( '../../assets/src/widgets/shared/background', () => ( { __esModule: true, default: class { constructor() { this.ctx = null; bgs.push( this ); } start() { this.ctx = this.ctx || 'ctx' + bgs.length; } hush() {} stop() { this.stopped = true; } clear() {} align() {} piece() {} parts() {} setEnabled() {} } } ) );
jest.mock( '../../assets/src/widgets/player/player.scss', () => ( {} ), { virtual: true } );

const sockets = [];
class FakeWS {
	constructor( url ) { this.url = url; this.on = {}; this.sent = []; this.readyState = 0; sockets.push( this ); }
	addEventListener( t, f ) { ( this.on[ t ] ||= [] ).push( f ); }
	send( s ) { this.sent.push( JSON.parse( s ) ); }
	close() { this.readyState = 3; }
	open() { this.readyState = 1; ( this.on.open || [] ).forEach( ( f ) => f() ); }
	msg( frame ) { ( this.on.message || [] ).forEach( ( f ) => f( { data: JSON.stringify( frame ) } ) ); }
}
FakeWS.OPEN = 1;
const log = [];
const audios = [];
class FakeAudio { constructor() { this.src = ''; this.on = {}; audios.push( this ); } addEventListener( t, f ) { this.on[ t ] = f; } play() { log.push( this.src ); return Promise.resolve(); } pause() {} removeAttribute() { this.src = ''; } }

test( 'a repeated transcription.started for the live recording keeps the voice and background', async () => {
	window.HTMLMediaElement.prototype.pause = () => {};
	window.HTMLMediaElement.prototype.play = () => Promise.resolve();
	window.WebSocket = FakeWS;
	window.Audio = FakeAudio;
	document.body.innerHTML = `<div id=r><p data-part=status></p><div data-part=live hidden><span class=vocalstack-player__badge></span></div><button data-part=listen></button><a data-part=share></a><audio data-part=media></audio><div data-part=transcript></div>
	<select data-part=language><option value="">Original</option><option value="es">Spanish</option></select><button data-part=speak hidden></button><button data-part=background hidden></button><span data-part=language-status></span></div>`;
	const dom = require( '../../assets/src/widgets/shared/dom' );
	dom.api.mockResolvedValue( { broadcastId: 'b1', live: { transcriptionId: 't1', state: 'live' }, sentences: [], lastSeq: 0 } );
	require( R + '/player/index.js' );
	const root = document.getElementById( 'r' );
	init( root, { source: 'broadcast', socket: 'wss://x', api: 'https://x', voices: [ 'es' ], ticket: 'k' } );
	await new Promise( ( r ) => setTimeout( r, 0 ) );
	const events = sockets.find( ( s ) => s.url.includes( '/events' ) );
	let sub = sockets.filter( ( s ) => s.url.includes( '/subscribe' ) ).pop();
	sub.open();
	// Listener picks Spanish and presses Play.
	const select = root.querySelector( '[data-part=language]' );
	select.value = 'es';
	select.dispatchEvent( new Event( 'change' ) );
	root.querySelector( '[data-part=speak]' ).click();
	// Three lines voiced; the first is being spoken, two wait.
	[ 1, 2, 3 ].forEach( ( id ) => sub.msg( { type: 'transcript.voice', sentenceId: id, lang: 'es', oggUrl: `v${ id }` } ) );
	await new Promise( ( r ) => setTimeout( r, 0 ) );
	expect( log ).toEqual( [ 'v1' ] );
	// Events socket reconnects (network blip / server restart): the current transcription.started is sent again.
	events.open();
	events.msg( { type: 'transcription.started', transcriptionId: 't1' } );
	await new Promise( ( r ) => setTimeout( r, 0 ) );
	sub = sockets.filter( ( s ) => s.url.includes( '/subscribe' ) ).pop();
	sub.open();
	// Next line of the same recording.
	sub.msg( { type: 'transcript.voice', sentenceId: 4, lang: 'es', oggUrl: 'v4' } );
	await new Promise( ( r ) => setTimeout( r, 0 ) );
	expect( bgs ).toHaveLength( 1 );
	expect( bgs[ 0 ].stopped ).toBeUndefined();
	// The lines received before the reconnect are still read, in order.
	const voice = audios.find( ( a ) => a.on.ended );
	voice.on.ended();
	voice.on.ended();
	voice.on.ended();
	expect( log ).toEqual( [ 'v1', 'v2', 'v3', 'v4' ] );
} );
