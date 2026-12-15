/**
 * The live background keeps a bounded amount of decoded audio, however long
 * the broadcast is heard.
 */
import Background from '../../assets/src/widgets/shared/background';

let clock = 0;
class FakeContext {
	constructor() {
		this.destination = {};
	}
	get currentTime() {
		return clock;
	}
	createGain() {
		return { gain: { value: 0 }, connect() {} };
	}
	createBufferSource() {
		return {
			connect() {},
			start() {
				FakeContext.started++;
			},
			stop() {},
			onended: null,
		};
	}
	decodeAudioData() {
		return Promise.resolve( { duration: 1 } );
	}
	resume() {
		return Promise.resolve();
	}
	close() {
		return Promise.resolve();
	}
}

FakeContext.started = 0;

const flush = async () => {
	await Promise.resolve();
	await Promise.resolve();
};

describe( 'Background', () => {
	beforeEach( () => {
		jest.useFakeTimers();
		clock = 0;
		window.AudioContext = FakeContext;
	} );

	afterEach( () => jest.useRealTimers() );

	it( 'holds a few minutes of pieces after an hour heard in sync', async () => {
		const bg = new Background( { ask() {} } );
		bg.start();
		for ( let s = 0; s < 3600; s++ ) {
			clock = s;
			bg.piece( { startS: s, endS: s + 1, audio: 'AAAA', readyUntilS: s + 1 } );
			await flush();
			if ( s % 5 === 0 ) {
				bg.align( s );
			}
		}
		expect( bg.pieces.size ).toBeLessThanOrEqual( 200 );
	} );

	it( 'holds a few minutes of pieces before anything plays', async () => {
		const bg = new Background( { ask() {} } );
		bg.start();
		for ( let s = 0; s < 1200; s++ ) {
			bg.piece( { startS: s, endS: s + 1, audio: 'AAAA' } );
			await flush();
		}
		expect( bg.pieces.size ).toBeLessThanOrEqual( 200 );
		expect( bg.pieces.has( 1199 ) ).toBe( true );
	} );

	it( 'plays nothing while hushed, until a line is read again', async () => {
		const bg = new Background( { ask() {} } );
		bg.start();
		bg.align( 0 );
		bg.hush(); // The listener paused the voice.
		FakeContext.started = 0;
		for ( let s = 1; s <= 30; s++ ) {
			clock = s;
			bg.piece( { startS: s, endS: s + 1, audio: 'AAAA' } );
			await flush();
		}
		expect( FakeContext.started ).toBe( 0 );
		bg.align( 31 );
		bg.piece( { startS: 31.5, endS: 32.5, audio: 'AAAA' } );
		await flush();
		expect( FakeContext.started ).toBeGreaterThan( 0 );
	} );

	it( 'holds a few minutes when the listener picked a line long ago', async () => {
		const bg = new Background( { ask() {} } );
		bg.start();
		// Live is at 1200 s; the listener picked a line at 0 and hears on from there.
		bg.align( 0 );
		for ( let s = 1200; s < 2400; s++ ) {
			clock = s - 1200;
			bg.piece( { startS: s, endS: s + 1, audio: 'AAAA' } );
			await flush();
			jest.advanceTimersByTime( 1000 );
		}
		expect( bg.pieces.size ).toBeLessThanOrEqual( 220 );
		expect( bg.sources.size ).toBeLessThanOrEqual( 40 );
		bg.stop();
	} );
} );
