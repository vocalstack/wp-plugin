/**
 * Upgrade offers from VocalStack refusals, and the settings a new
 * transcription sends.
 */
// WordPress provides these at runtime (webpack externals); not installed here.
jest.mock( '@wordpress/api-fetch', () => jest.fn(), { virtual: true } );
jest.mock( '@wordpress/url', () => ( { addQueryArgs: ( path ) => path } ), { virtual: true } );
jest.mock( '@wordpress/components', () => ( { Button: () => null } ), { virtual: true } );

import { errorMessage, upgradeFor, upgradeOf } from '../../assets/src/settings/lib/api';
import { limitText } from '../../assets/src/shared/UpgradeOffer';
import { newSettings } from '../../assets/src/settings/lib/defaults';

const refusal = ( details, message = 'Files on the Starter plan are at most 2 GB.' ) => ( { code: 'payload_too_large', message, data: { details } } );

describe( 'upgrade offers', () => {
	const offer = { plan: 'pro', name: 'Pro', limit: 5e9, url: 'https://app.vocalstack.com/billing?open=premium' };

	it( 'reads the offer, its metric and the current plan', () => {
		expect( upgradeOf( refusal( { metric: 'max_file_bytes', planName: 'Starter', upgrade: offer } ) ) ).toEqual( { ...offer, metric: 'max_file_bytes', planName: 'Starter' } );
	} );

	it( 'ignores refusals without one, and links that are not https', () => {
		expect( upgradeOf( refusal( {} ) ) ).toBeNull();
		expect( upgradeOf( { message: 'x' } ) ).toBeNull();
		expect( upgradeOf( refusal( { upgrade: { ...offer, url: 'javascript:alert(1)' } } ) ) ).toBeNull();
	} );

	it( 'finds the offer from the message a screen keeps, also after a file name', () => {
		const message = errorMessage( refusal( { metric: 'max_file_bytes', upgrade: offer }, 'Too big for your plan.' ) );
		expect( message ).toBe( 'Too big for your plan.' );
		expect( upgradeFor( message ).name ).toBe( 'Pro' );
		expect( upgradeFor( `interview.mp3: ${ message }` ).name ).toBe( 'Pro' );
		expect( upgradeFor( 'Something else.' ) ).toBeNull();
		expect( upgradeFor( '' ) ).toBeNull();
	} );

	it( 'says what the offered plan allows', () => {
		expect( limitText( 'max_transcription_seconds', 4 * 3600 ) ).toBe( 'transcriptions up to 4 hours' );
		expect( limitText( 'max_file_bytes', 5e9 ) ).toBe( 'files up to 5 GB' );
		expect( limitText( 'concurrent_transcriptions', 5 ) ).toBe( '5 transcriptions at once' );
		expect( limitText( 'creates_per_hour', null ) ).toBe( 'no limit' );
		expect( limitText( 'something_new', 3 ) ).toBe( '' );
	} );
} );

describe( 'newSettings', () => {
	it( 'sends translate only when languages are chosen, without the spoken one', () => {
		expect( newSettings( { language: '', speakers: 'auto' } ) ).toEqual( { speakerLabels: 'auto' } );
		expect( newSettings( { language: 'en', speakers: 'on', translate: [ 'en', 'es', 'es', 'fr' ] } ) ).toEqual( { speakerLabels: 'on', spokenLanguage: 'en', translate: [ 'es', 'fr' ] } );
	} );

	it( 'asks for a summary, and a silence limit for live recordings', () => {
		const s = newSettings( { language: '', speakers: 'off', summary: true, live: true } );
		expect( s ).toMatchObject( { summary: true, title: true, summaryTranslations: true } );
		expect( s.maxSilenceS ).toBe( 600 );
	} );
} );
