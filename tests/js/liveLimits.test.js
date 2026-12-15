/**
 * The warnings a live recording's publisher shows before VocalStack ends it.
 */
import { endedMessage, liveNotice, span } from '../../assets/src/widgets/shared/live-limits';

describe( 'span', () => {
	it( 'says seconds, minutes or hours', () => {
		expect( span( 45 ) ).toBe( '45 seconds' );
		expect( span( 1 ) ).toBe( '1 second' );
		expect( span( 300 ) ).toBe( '5 minutes' );
		expect( span( 3600 ) ).toBe( '60 minutes' );
		expect( span( 7200 ) ).toBe( '2 hours' );
		expect( span( -3 ) ).toBe( '0 seconds' );
	} );
} );

describe( 'liveNotice', () => {
	it( 'says nothing while far from both limits', () => {
		expect( liveNotice( { elapsed: 60, maxSeconds: 3600, silent: 10, maxSilenceS: 300 } ) ).toBeNull();
		expect( liveNotice( { elapsed: 60 } ) ).toBeNull();
	} );

	it( 'warns a minute before a silence ends it', () => {
		const n = liveNotice( { elapsed: 600, maxSeconds: 3600, silent: 250, maxSilenceS: 300 } );
		expect( n.kind ).toBe( 'silence' );
		expect( n.endsInS ).toBe( 50 );
		expect( n.text ).toContain( '50 seconds' );
	} );

	it( 'warns halfway through a short silence limit', () => {
		expect( liveNotice( { elapsed: 30, silent: 40, maxSilenceS: 60 } )?.kind ).toBe( 'silence' );
		expect( liveNotice( { elapsed: 30, silent: 20, maxSilenceS: 60 } ) ).toBeNull();
	} );

	it( 'warns in the last ten minutes of the time limit', () => {
		expect( liveNotice( { elapsed: 2900, maxSeconds: 3600 } ) ).toBeNull();
		const n = liveNotice( { elapsed: 3300, maxSeconds: 3600 } );
		expect( n.kind ).toBe( 'time' );
		expect( n.text ).toContain( '5 minutes' );
		expect( liveNotice( { elapsed: 3700, maxSeconds: 3600 } ) ).toBeNull();
	} );

	it( 'puts the silence first', () => {
		expect( liveNotice( { elapsed: 3300, maxSeconds: 3600, silent: 290, maxSilenceS: 300 } ).kind ).toBe( 'silence' );
	} );
} );

describe( 'endedMessage', () => {
	it( 'names why VocalStack ended it', () => {
		expect( endedMessage( 'max_duration' ) ).toContain( 'time limit' );
		expect( endedMessage( 'max_silence', 300 ) ).toContain( '5 minutes' );
		expect( endedMessage( 'max_silence' ) ).toContain( 'nothing said' );
		expect( endedMessage( 'eof' ) ).toBeNull();
		expect( endedMessage( undefined ) ).toBeNull();
	} );
} );
