/**
 * A listener who stays from one recording of a broadcast to the next keeps
 * picking lines live and keeps the Background sound button.
 *
 * Adapted from the reproduction by the 0.7.0 review (round 9).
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
jest.mock( '../../assets/src/widgets/shared/transcript', () => class { constructor() { this.options = {}; globalThis.__view = this; } set() {} upsert() {} setDraft() {} link() {} highlightId() {} } );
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

const tick = () => new Promise( ( r ) => setTimeout( r, 0 ) );
async function setup( src ) {
	window.HTMLMediaElement.prototype.pause = () => {};
	window.HTMLMediaElement.prototype.play = () => Promise.resolve();
	window.WebSocket = FakeWS;
	window.Audio = FakeAudio;
	document.body.innerHTML = `<div id=r><p data-part=status></p><div data-part=live hidden><span class=vocalstack-player__badge></span></div><button data-part=listen></button><a data-part=share></a><audio data-part=media></audio><div data-part=transcript></div>
	<select data-part=language><option value="">Original</option><option value="es">Spanish</option></select><button data-part=speak hidden></button><button data-part=background hidden></button><span data-part=language-status></span></div>`;
	const dom = require( '../../assets/src/widgets/shared/dom' );
	dom.api.mockImplementation( async ( c, route ) => route === 'widgets/player/source' ? src : ( route === 'widgets/player/translation' ? { transcriptionId: 't0', voice: true, sentences: [ { id: 1, start: 0, end: 1, text: 'a', original: 'a' }, { id: 2, start: 1, end: 2, text: 'b', original: 'b' } ] } : { sentences: [], lastSeq: 0 } ) );
	require( R + '/player/index.js' );
	const root = document.getElementById( 'r' );
	init( root, { source: 'broadcast', socket: 'wss://x', api: 'https://x', voices: [ 'es' ], ticket: 'k' } );
	await tick();
	return root;
}
const subs = () => sockets.filter( ( s ) => s.url.includes( '/subscribe' ) );

test( 'the next recording keeps live line picking and the background button', async () => {
	const root = await setup( { broadcastId: 'b1', live: { transcriptionId: 't1', state: 'live' }, sentences: [], lastSeq: 0 } );
	const events = sockets.find( ( s ) => s.url.includes( '/events' ) );
	let sub = subs().pop();
	sub.open();
	const select = root.querySelector( '[data-part=language]' );
	select.value = 'es';
	select.dispatchEvent( new Event( 'change' ) );
	root.querySelector( '[data-part=speak]' ).click();
	sub.msg( { type: 'transcript.voice', sentenceId: 0, lang: 'es', oggUrl: 'a0' } );
	await tick();
	const voice = audios.find( ( a ) => a.on.ended );
	voice.on.ended();
	sub.msg( { type: 'recording.state', state: 'ended' } );
	sub.msg( { type: 'recording.media', state: 'sealed', kind: 'delivery' } );
	await tick();
	events.open();
	events.msg( { type: 'transcription.started', transcriptionId: 't2' } );
	await tick();
	sub = subs().pop();
	sub.open();
	sub.msg( { type: 'subscribe.ready', lastSeq: 0 } );
	await tick();
	sub.msg( { type: 'transcript.voice', sentenceId: 0, lang: 'es', oggUrl: 'b0' } );
	await tick();
	expect( log ).toContain( 'b0' );
	expect( typeof globalThis.__view.onPick ).toBe( 'function' );
	expect( String( globalThis.__view.onPick ) ).toContain( 'stopLiveAudio' );
	expect( root.querySelector( '[data-part=background]' ).hidden ).toBe( false );
} );
