/**
 * VocalStack Search block.
 */
import { registerBlockType } from '@wordpress/blocks';
import { __ } from '@wordpress/i18n';
import { simpleEdit } from '../shared/simple';
import metadata from './block.json';

registerBlockType( metadata.name, {
	edit: simpleEdit( metadata, {
		icon: 'search',
		fields: [
		{ key: 'tag', kind: 'text', label: __( 'Tag', 'vocalstack' ), help: __( 'The name of a tag from the VocalStack page. Only the transcriptions that carry it can be found.', 'vocalstack' ) },
		{ key: 'title', kind: 'text', label: __( 'Heading', 'vocalstack' ) },
		{ key: 'placeholder', kind: 'text', label: __( 'Placeholder', 'vocalstack' ) },
		{ key: 'video', kind: 'toggle', label: __( 'Show the video', 'vocalstack' ), help: __( 'A result with a video plays as video (a YouTube link in YouTube’s player). Off plays its sound only.', 'vocalstack' ) },
		{ key: 'meaning', kind: 'toggle', label: __( 'Also search by meaning', 'vocalstack' ), help: __( 'Finds lines that say it in other words. Pay-as-you-go accounts get 60 such searches an hour; the site uses at most 40.', 'vocalstack' ) },
		{ key: 'limit', kind: 'number', label: __( 'How many results', 'vocalstack' ), help: __( '0 shows 10.', 'vocalstack' ) },
	],
		ready: ( a ) => Boolean( a.tag ),
		hint: __( 'Name a tag in the block’s settings. Tag transcriptions on the VocalStack page to make them searchable here.', 'vocalstack' ),
	} ),
} );
