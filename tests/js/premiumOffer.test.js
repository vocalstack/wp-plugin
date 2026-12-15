/**
 * The upgrade card's arithmetic: every number is VocalStack's.
 */
jest.mock( '@wordpress/api-fetch', () => jest.fn(), { virtual: true } );
jest.mock( '@wordpress/element', () => ( { useEffect: () => {}, useState: ( v ) => [ v, () => {} ] } ), { virtual: true } );
jest.mock( '@wordpress/i18n', () => ( { __: ( s ) => s, _n: ( s ) => s, sprintf: ( s ) => s } ), { virtual: true } );

import { bytes, times } from '../../assets/src/settings/components/PremiumOffer';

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
} );
