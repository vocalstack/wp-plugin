/**
 * A live spoken translation arriving in pieces (`transcript.voice` `part`,
 * `parts`, `more`): played in part order, a line's rest waited for, a late
 * extra part played once, nothing twice.
 */
import VoiceQueue, { HOLD_MS } from '../../assets/src/widgets/shared/voice-queue';

class FakeAudio {
	constructor() {
		this.on = {};
		this.src = '';
		this.played = [];
	}
	addEventListener( type, fn ) {
		this.on[ type ] = fn;
	}
	play() {
		FakeAudio.log.push( this.src );
		return Promise.resolve();
	}
	pause() {}
	removeAttribute() {
		this.src = '';
	}
	end() {
		this.on.ended?.();
	}
}
FakeAudio.log = [];

let queue;
const clip = ( id, part = 0, more = false ) => ( { id, part, more, src: `s${ id }p${ part }` } );
const heard = () => FakeAudio.log.filter( ( src ) => src );

beforeEach( () => {
	jest.useFakeTimers();
	FakeAudio.log = [];
	window.Audio = FakeAudio;
	queue = new VoiceQueue();
	queue.live();
	queue.resume(); // Live, nothing yet: the first clip to arrive plays.
} );

afterEach( () => jest.useRealTimers() );

describe( 'VoiceQueue live pieces', () => {
	it( 'plays the pieces of a line in part order', () => {
		queue.push( clip( 1, 0, true ) );
		queue.push( clip( 1, 2 ) );
		queue.push( clip( 1, 1, true ) );
		queue.el.end();
		queue.el.end();
		expect( heard() ).toEqual( [ 's1p0', 's1p1', 's1p2' ] );
	} );

	it( 'waits for the rest of a line before reading a newer one', () => {
		queue.push( clip( 1, 0, true ) );
		queue.push( clip( 2, 0 ) );
		queue.el.end(); // s1p0 finished; s1p1 is still to come.
		expect( heard() ).toEqual( [ 's1p0' ] );
		queue.push( clip( 1, 1 ) );
		queue.el.end();
		expect( heard() ).toEqual( [ 's1p0', 's1p1', 's2p0' ] );
	} );

	it( 'reads on when voiceStatus done closes the line', () => {
		queue.push( clip( 1, 0, true ) );
		queue.push( clip( 2, 0 ) );
		queue.el.end();
		queue.close( 1 );
		expect( heard() ).toEqual( [ 's1p0', 's2p0' ] );
	} );

	it( 'reads on after a while when the rest never comes', () => {
		queue.push( clip( 1, 0, true ) );
		queue.push( clip( 2, 0 ) );
		queue.el.end();
		jest.advanceTimersByTime( HOLD_MS + 10 );
		expect( heard() ).toEqual( [ 's1p0', 's2p0' ] );
	} );

	it( 'plays a late extra part of a heard line once, next, without the line again', () => {
		queue.push( clip( 1, 0 ) );
		queue.push( clip( 2, 0 ) );
		queue.push( clip( 3, 0 ) );
		queue.el.end(); // Now on line 2.
		queue.push( clip( 1, 1 ) ); // Words a correction joined to line 1.
		queue.el.end();
		queue.el.end();
		expect( heard() ).toEqual( [ 's1p0', 's2p0', 's1p1', 's3p0' ] );
	} );

	it( 'never queues the same piece twice', () => {
		expect( queue.push( clip( 1, 0 ) ) ).toBe( true );
		expect( queue.push( clip( 1, 0 ) ) ).toBe( false );
		expect( queue.has( 1 ) ).toBe( true );
		expect( queue.has( 2 ) ).toBe( false );
	} );
} );

describe( 'VoiceQueue picking a line live', () => {
	it( 'keeps reading the picked line when the next live clip arrives', () => {
		queue.push( clip( 1 ) );
		queue.el.end();
		queue.push( clip( 2 ) );
		queue.el.end(); // Everything said was heard: waiting for the next clip.
		queue.playFrom( 1 );
		expect( queue.current ).toBe( 1 );
		queue.push( clip( 3 ) );
		expect( queue.current ).toBe( 1 );
		queue.el.end();
		expect( queue.current ).toBe( 2 );
	} );

	it( 'is not cut off by a wait for the rest of another line', () => {
		queue.push( clip( 1 ) );
		queue.el.end();
		queue.push( clip( 2, 0, true ) );
		queue.el.end(); // Waiting for the rest of line 2.
		queue.playFrom( 1 );
		jest.advanceTimersByTime( HOLD_MS + 1000 );
		expect( queue.current ).toBe( 1 );
	} );

	it( 'does not play the last clip again on resume after hearing everything', () => {
		queue.push( clip( 1 ) );
		queue.el.end();
		queue.pause();
		queue.resume();
		expect( heard() ).toEqual( [ 's1p0' ] );
		queue.push( clip( 2 ) );
		expect( heard() ).toEqual( [ 's1p0', 's2p0' ] );
	} );

	it( 'reads the clips that came while paused when resumed', () => {
		queue.push( clip( 1 ) );
		queue.el.end(); // Heard everything: waiting.
		queue.pause();
		queue.push( clip( 2 ) );
		queue.push( clip( 3 ) );
		queue.resume();
		expect( queue.current ).toBe( 2 );
		queue.el.end();
		expect( heard() ).toEqual( [ 's1p0', 's2p0', 's3p0' ] );
	} );

	it( 'does not repeat a piece when the wait for the rest of a line ends while paused', () => {
		queue.push( clip( 1, 0, true ) );
		queue.el.end(); // Waiting for the rest of line 1.
		queue.pause();
		jest.advanceTimersByTime( HOLD_MS + 1000 ); // The wait ends while paused.
		queue.resume();
		expect( heard() ).toEqual( [ 's1p0' ] );
		queue.push( clip( 2 ) );
		expect( heard() ).toEqual( [ 's1p0', 's2p0' ] );
	} );

	it( 'does not repeat a piece when voiceStatus done closes the line while paused', () => {
		queue.push( clip( 1, 0, true ) );
		queue.el.end();
		queue.pause();
		queue.close( 1 );
		queue.resume();
		expect( heard() ).toEqual( [ 's1p0' ] );
	} );

	it( 'reads the next recording, whose lines are numbered from 0 again, after live()', () => {
		queue.push( clip( 0 ) );
		queue.el.end();
		queue.push( clip( 1 ) );
		queue.el.end();
		queue.live(); // The broadcast's next recording (what goLive does).
		queue.resume();
		expect( queue.push( { id: 0, part: 0, src: 'next0' } ) ).toBe( true );
		expect( heard() ).toEqual( [ 's0p0', 's1p0', 'next0' ] );
	} );
} );
