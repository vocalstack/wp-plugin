/**
 * VocalStack Summary block.
 */
import { registerBlockType } from '@wordpress/blocks';
import { __ } from '@wordpress/i18n';
import { simpleEdit } from '../shared/simple';
import metadata from './block.json';

registerBlockType( metadata.name, {
	edit: simpleEdit( metadata, {
		icon: 'text-page',
		fields: [
		{ key: 'source', kind: 'source' },
		{ key: 'id', kind: 'id' },
		{ key: 'heading', kind: 'toggle', label: __( 'Show the title', 'vocalstack' ) },
	],
		ready: ( a ) => Boolean( a.id ),
		hint: __( 'Choose a transcribed file or a transcription. Its summary is written on the transcription’s Summary tab on the VocalStack page.', 'vocalstack' ),
	} ),
} );
