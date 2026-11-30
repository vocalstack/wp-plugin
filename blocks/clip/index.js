/**
 * VocalStack Clip block.
 */
import { registerBlockType } from '@wordpress/blocks';
import { __ } from '@wordpress/i18n';
import { simpleEdit } from '../shared/simple';
import metadata from './block.json';

registerBlockType( metadata.name, {
	edit: simpleEdit( metadata, {
		icon: 'format-quote',
		fields: [
		{ key: 'source', kind: 'source' },
		{ key: 'id', kind: 'id' },
		{ key: 'start', kind: 'text', label: __( 'From', 'vocalstack' ), help: __( 'A time in the audio, such as 1:30.', 'vocalstack' ) },
		{ key: 'end', kind: 'text', label: __( 'To', 'vocalstack' ), help: __( 'A time in the audio, such as 1:52.', 'vocalstack' ) },
		{ key: 'cite', kind: 'text', label: __( 'Who is quoted', 'vocalstack' ) },
	],
		ready: ( a ) => Boolean( a.id && a.end ),
		hint: __( 'Choose a transcribed file or a transcription, then the times the clip runs from and to.', 'vocalstack' ),
	} ),
} );
