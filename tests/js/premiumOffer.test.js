/**
 * The upgrade card's arithmetic: every number is VocalStack's.
 */
jest.mock( '@wordpress/api-fetch', () => jest.fn(), { virtual: true } );
jest.mock( '@wordpress/element', () => ( { useEffect: () => {}, useState: ( v ) => [ v, () => {} ] } ), { virtual: true } );
jest.mock( '@wordpress/i18n', () => ( { __: ( s ) => s, _n: ( s ) => s, sprintf: ( s ) => s } ), { virtual: true } );

import { bytes, perHourRows, times } from '../../assets/src/settings/components/PremiumOffer';

describe( 'upgrade card', () => {
	it( 'says how many times more the next plan allows', () => {
		const current = 4;
		expect( times( current, current * 10 ) ).toBe( '10×' );
		expect( times( current, current * 2.5 ) ).toBe( '2.5×' );
		expect( times( current, null ) ).toBe( '∞' );
		expect( times( current, current ) ).toBe( '' );
		expect( times( null, current ) ).toBe( '' );
	} );

	it( 'reads sizes the way they were set', () => {
		expect( bytes( 2 * 1024 ** 3 ) ).toBe( '2 GB' );
		expect( bytes( 5e9 ) ).toBe( '5 GB' );
		expect( bytes( 1500e6 ) ).toBe( '1.5 GB' );
	} );

	it( 'shows an account that never paid its lower hourly limit, then the one after a top-up', () => {
		// Arbitrary: the plugin keeps no limits of its own.
		const [ unpaid, paid, next ] = [ 3, 30, 300 ];
		const offer = ( hasPaid ) => ( {
			hasPaid,
			current: { name: 'Pay as you go', limits: { createsPerHour: paid, createsPerHourUnpaid: unpaid } },
			upgrade: { name: 'Premium', limits: { createsPerHour: next } },
		} );
		const never = perHourRows( offer( false ) );
		expect( never.map( ( r ) => r.value ) ).toEqual( [ unpaid, paid, next ] );
		expect( never.find( ( r ) => r.you ).value ).toBe( unpaid );
		expect( times( unpaid, next ) ).toBe( '100×' );

		const topped = perHourRows( offer( true ) );
		expect( topped.map( ( r ) => r.value ) ).toEqual( [ paid, next ] );
		expect( topped[ 0 ].you ).toBe( true );

		// No lower limit for unpaid accounts on this plan: two rows.
		const same = offer( false );
		same.current.limits.createsPerHourUnpaid = paid;
		expect( perHourRows( same ) ).toHaveLength( 2 );
	} );
} );
