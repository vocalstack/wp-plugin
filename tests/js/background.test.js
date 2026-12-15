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
		return { connect() {}, start() {}, stop() {}, onended: null };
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

const flush = async () => {
	await Promise.resolve();
	await Promise.resolve();
};

describe( 'Background', () => {
	beforeEach( () => {
		clock = 0;
		window.AudioContext = FakeContext;
	} );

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
} );
