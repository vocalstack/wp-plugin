/**
 * VocalStack Transcript Download block.
 */
import { registerBlockType } from '@wordpress/blocks';
import { __ } from '@wordpress/i18n';
import { simpleEdit } from '../shared/simple';
import metadata from './block.json';

registerBlockType( metadata.name, {
	edit: simpleEdit( metadata, {
		icon: 'download',
		fields: [
		{ key: 'source', kind: 'source' },
		{ key: 'id', kind: 'id' },
		{ key: 'formats', kind: 'text', label: __( 'Formats', 'vocalstack' ), help: __( 'Comma-separated: txt, md, srt, vtt, pdf.', 'vocalstack' ) },
		{ key: 'title', kind: 'text', label: __( 'Heading', 'vocalstack' ) },
	],
		ready: ( a ) => Boolean( a.id ),
		hint: __( 'Choose a transcribed file or a transcription.', 'vocalstack' ),
	} ),
} );
