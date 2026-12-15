/**
 * Bulk actions on the Media Library tab.
 */
jest.mock( '@wordpress/i18n', () => ( { __: ( s ) => s } ), { virtual: true } );

import { onlyOneAtATime, runEach, stopTargets, transcribeTargets, transcriptsText } from '../../assets/src/settings/lib/bulk';

const rows = [
	{ id: 1, state: '' },
	{ id: 2, state: 'failed' },
	{ id: 3, state: 'done' },
	{ id: 4, state: 'transcribing' },
	{ id: 5, state: '' },
];

describe( 'transcribing several files', () => {
	it( 'is refused on Pay as you go only', () => {
		expect( onlyOneAtATime( { enabled: true, planId: 'payg' } ) ).toBe( true );
		expect( onlyOneAtATime( { enabled: true, planId: 'premium' } ) ).toBe( false );
		expect( onlyOneAtATime( { enabled: true, planId: 'custom-acme' } ) ).toBe( false );
		// Billing off: nothing is charged, nothing to upgrade.
		expect( onlyOneAtATime( { enabled: false, planId: 'payg' } ) ).toBe( false );
		// The plan could not be read (a key without billing access, an older cached answer).
		expect( onlyOneAtATime( null ) ).toBe( false );
		expect( onlyOneAtATime( { enabled: true } ) ).toBe( false );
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
