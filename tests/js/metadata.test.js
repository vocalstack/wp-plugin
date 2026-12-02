/**
 * The Details tab sends only what changed, and null for what was emptied.
 */
import { metadataPatch } from '../../assets/src/settings/lib/metadata';

const fields = [
	{ key: 'location', system: true, type: 'text' },
	{ key: 'episode', system: true, type: 'number' },
	{ key: 'license', system: true, type: 'text' },
	{ key: 'preacher', system: false, type: 'text' },
	{ key: 'topics', system: false, type: 'multi_choice' },
];
const metadata = { location: 'Cluj', license: 'MIT', custom: { preacher: 'Ana', topics: [ 'faith' ] } };

describe( 'metadataPatch', () => {
	it( 'is empty when nothing changed', () => {
		expect( metadataPatch( fields, metadata, { location: 'Cluj', topics: [ 'faith' ], episode: '' } ) ).toEqual( {} );
	} );

	it( 'sends changes, numbers as numbers, and null for emptied fields', () => {
		expect( metadataPatch( fields, metadata, { location: '', episode: '4', preacher: 'Ion', topics: [] } ) ).toEqual( {
			location: null,
			episode: 4,
			custom: { preacher: 'Ion', topics: null },
		} );
	} );
} );
