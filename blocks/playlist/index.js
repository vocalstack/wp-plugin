/**
 * VocalStack Playlist block.
 */
import { registerBlockType } from '@wordpress/blocks';
import { __ } from '@wordpress/i18n';
import { simpleEdit } from '../shared/simple';
import metadata from './block.json';

registerBlockType( metadata.name, {
	edit: simpleEdit( metadata, {
		icon: 'playlist-audio',
		fields: [
		{ key: 'tag', kind: 'text', label: __( 'Tag', 'vocalstack' ), help: __( 'The name of a tag from the VocalStack page. The playlist lists the transcriptions that carry it.', 'vocalstack' ) },
		{ key: 'title', kind: 'text', label: __( 'Heading', 'vocalstack' ) },
		{ key: 'limit', kind: 'number', label: __( 'How many to list', 'vocalstack' ), help: __( '0 lists 20; at most 50.', 'vocalstack' ) },
		{ key: 'video', kind: 'toggle', label: __( 'Show the video', 'vocalstack' ), help: __( 'A result with a video plays as video (a YouTube link in YouTube’s player). Off plays its sound only.', 'vocalstack' ) },
		{ key: 'transcript', kind: 'toggle', label: __( 'Show the transcript', 'vocalstack' ) },
		{ key: 'timestamps', kind: 'toggle', label: __( 'Show timestamps', 'vocalstack' ) },
		{ key: 'speakers', kind: 'toggle', label: __( 'Show speakers', 'vocalstack' ) },
	],
		ready: ( a ) => Boolean( a.tag ),
		hint: __( 'Name a tag in the block’s settings. Tag transcriptions on the VocalStack page to list them here.', 'vocalstack' ),
	} ),
} );
