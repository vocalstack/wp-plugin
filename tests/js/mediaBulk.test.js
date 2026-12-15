/**
 * Bulk actions on the Media Library tab.
 */
jest.mock( '@wordpress/i18n', () => ( { __: ( s ) => s } ), { virtual: true } );

import { queueNote, runEach, stopTargets, transcribeTargets, transcriptsText } from '../../assets/src/settings/lib/bulk';

const rows = [
	{ id: 1, state: '' },
	{ id: 2, state: 'failed' },
	{ id: 3, state: 'done' },
	{ id: 4, state: 'transcribing' },
	{ id: 5, state: '' },
];

describe( 'transcribing several files', () => {
	it( 'says how many start now and how many wait, from the plan VocalStack reports', () => {
		// Arbitrary: the plugin has no limit of its own.
		const limit = 7;
		const plan = ( running, planId = 'payg' ) => ( { enabled: true, planId, concurrentLimit: limit, running } );
		expect( queueNote( plan( 0 ), limit ) ).toBeNull();
		expect( queueNote( plan( 0 ), limit + 4 ) ).toEqual( { limit, now: limit, wait: 4, upgrade: true } );
		expect( queueNote( plan( 2 ), limit ) ).toEqual( { limit, now: limit - 2, wait: 2, upgrade: true } );
		expect( queueNote( plan( limit + 1 ), 3 ) ).toEqual( { limit, now: 0, wait: 3, upgrade: true } );
		// Premium is mentioned only to Pay as you go accounts.
		expect( queueNote( plan( 0, 'premium' ), limit + 1 ).upgrade ).toBe( false );
		// No limit, or it could not be read: nothing to say, and nothing is held back.
		expect( queueNote( { enabled: true, planId: 'payg', concurrentLimit: null }, 100 ) ).toBeNull();
		expect( queueNote( null, 100 ) ).toBeNull();
	} );

	it( 'starts the selected files that are not running, and those with a transcript only when asked', () => {
		const ids = new Set( [ 1, 2, 3, 4 ] );
		const first = transcribeTargets( rows, ids );
		expect( first.start.map( ( r ) => r.id ) ).toEqual( [ 1, 2 ] );
		expect( first.done.map( ( r ) => r.id ) ).toEqual( [ 3 ] );
		expect( first.pending.map( ( r ) => r.id ) ).toEqual( [ 4 ] );
		expect( transcribeTargets( rows, ids, true ).start.map( ( r ) => r.id ) ).toEqual( [ 1, 2, 3 ] );
	} );

	it( 'stops only the selected files that are running', () => {
		expect( stopTargets( rows, new Set( [ 1, 4, 5 ] ) ).map( ( r ) => r.id ) ).toEqual( [ 4 ] );
	} );
} );

describe( 'running a bulk action', () => {
	it( 'runs a few at a time and reports each', async () => {
		let running = 0;
		let most = 0;
		const done = [];
		const result = await runEach(
			[ 1, 2, 3, 4, 5, 6, 7 ],
			async ( n ) => {
				running++;
				most = Math.max( most, running );
				await new Promise( ( r ) => setTimeout( r, 5 ) );
				running--;
				return n * 2;
			},
			{ concurrency: 3, onDone: ( n, r, e ) => done.push( [ n, r, e ] ) }
		);
		expect( most ).toBe( 3 );
		expect( done.map( ( d ) => d[ 1 ] ).sort( ( a, b ) => a - b ) ).toEqual( [ 2, 4, 6, 8, 10, 12, 14 ] );
		expect( result ).toEqual( { stoppedBy: null, notStarted: [] } );
	} );

	it( 'goes on after an error about one file', async () => {
		const seen = [];
		const result = await runEach(
			[ 1, 2, 3 ],
			async ( n ) => {
				if ( n === 1 ) throw { code: 'vocalstack_no_file' };
				return n;
			},
			{ concurrency: 1, onDone: ( n, r, e ) => seen.push( e ? 'error' : r ) }
		);
		expect( seen ).toEqual( [ 'error', 2, 3 ] );
		expect( result.notStarted ).toEqual( [] );
	} );

	it( 'starts nothing more after an account error, so the rest are not all marked failed', async () => {
		const started = [];
		const refusal = { code: 'vocalstack_insufficient_balance', message: 'No credit left.' };
		const result = await runEach(
			[ 1, 2, 3, 4, 5 ],
			async ( n ) => {
				started.push( n );
				if ( n === 2 ) throw refusal;
				return n;
			},
			{ concurrency: 1 }
		);
		expect( started ).toEqual( [ 1, 2 ] );
		expect( result.stoppedBy ).toBe( refusal );
		expect( result.notStarted ).toEqual( [ 3, 4, 5 ] );
	} );
} );

describe( 'downloading transcripts', () => {
	it( 'puts each under its title, and leaves out files without one', () => {
		expect(
			transcriptsText( [
				{ title: 'Interview', transcript: 'Hello there.\n' },
				{ title: 'Empty', transcript: '' },
				{ title: 'Talk', transcript: 'Welcome.' },
			] )
		).toBe( 'Interview\n=========\n\nHello there.\n\n\nTalk\n====\n\nWelcome.\n' );
	} );
} );
