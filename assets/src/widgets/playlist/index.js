/**
 * The playlist widget: the transcriptions that carry the widget's tag. One
 * plays at a time, in a player above the list.
 */
import { __ } from '@wordpress/i18n';
import { api, boot, clock, part, status } from '../shared/dom';
import { openPlayer } from '../shared/stage';
import './playlist.scss';
import '../search/search.scss';

boot( 'playlist', async ( root, config ) => {
	const line = part( root, 'status' );
	const list = part( root, 'list' );
	const stage = part( root, 'stage' );

	const open = async ( item, button, play ) => {
		list.querySelectorAll( '[aria-current]' ).forEach( ( el ) => el.removeAttribute( 'aria-current' ) );
		button.setAttribute( 'aria-current', 'true' );
		try {
			// `play` starts it from the beginning; the first item only loads.
			await openPlayer( config, stage, item.id, play ? 0 : undefined );
			status( line, '' );
		} catch ( error ) {
			status( line, error.message, true );
		}
	};

	try {
		const { items = [] } = await api( config, 'widgets/playlist', { params: { ticket: config.ticket } } );
		if ( ! items.length ) {
			status( line, __( 'Nothing here yet.', 'vocalstack' ) );
			return;
		}
		const buttons = items.map( ( item ) => {
			const row = document.createElement( 'li' );
			row.className = 'vocalstack-playlist__item';
			const button = document.createElement( 'button' );
			button.type = 'button';
			button.className = 'vocalstack-playlist__play';
			const title = document.createElement( 'span' );
			title.className = 'vocalstack-playlist__name';
			title.textContent = item.title || __( 'Untitled', 'vocalstack' );
			const meta = document.createElement( 'span' );
			meta.className = 'vocalstack-playlist__meta';
			const date = item.date ? new Date( item.date ) : null;
			meta.textContent = [ date && ! Number.isNaN( date.getTime() ) ? date.toLocaleDateString() : '', item.duration ? clock( item.duration ) : '' ].filter( Boolean ).join( ' · ' );
			button.append( title, meta );
			button.addEventListener( 'click', () => open( item, button, true ) );
			row.append( button );
			list.append( row );
			return button;
		} );
		list.hidden = false;
		status( line, '' );
		open( items[ 0 ], buttons[ 0 ], false );
	} catch ( error ) {
		status( line, error.message, true );
	}
} );
