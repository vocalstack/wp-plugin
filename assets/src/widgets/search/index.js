/**
 * The search widget: find what was said in the transcriptions that carry the
 * widget's tag, and play a hit from the line that was found.
 */
import { __, _n, sprintf } from '@wordpress/i18n';
import { api, boot, clock, part, status } from '../shared/dom';
import { openPlayer } from '../shared/stage';
import { highlight } from './highlight';
import './search.scss';

boot( 'search', ( root, config ) => {
	const form = part( root, 'form' );
	const field = part( root, 'field' );
	const line = part( root, 'status' );
	const results = part( root, 'results' );
	const stage = part( root, 'stage' );
	let asked = 0;

	const open = async ( hit, button ) => {
		results.querySelectorAll( '[aria-current]' ).forEach( ( el ) => el.removeAttribute( 'aria-current' ) );
		button.setAttribute( 'aria-current', 'true' );
		try {
			await openPlayer( config, stage, hit.transcription, hit.start );
			stage.scrollIntoView?.( { block: 'nearest', behavior: 'smooth' } );
		} catch ( error ) {
			status( line, error.message, true );
		}
	};

	const show = ( hits ) => {
		results.replaceChildren(
			...hits.map( ( hit ) => {
				const item = document.createElement( 'li' );
				item.className = 'vocalstack-search__result';
				const button = document.createElement( 'button' );
				button.type = 'button';
				button.className = 'vocalstack-search__hit';
				const where = document.createElement( 'span' );
				where.className = 'vocalstack-search__where';
				where.textContent = [ hit.title, clock( hit.start ) ].filter( Boolean ).join( ' · ' );
				const text = document.createElement( 'span' );
				text.className = 'vocalstack-search__text';
				highlight( text, hit.text, hit.matches );
				button.append( where, text );
				button.addEventListener( 'click', () => open( hit, button ) );
				item.append( button );
				return item;
			} )
		);
		results.hidden = hits.length === 0;
	};

	form.addEventListener( 'submit', async ( event ) => {
		event.preventDefault();
		const q = field.value.trim();
		if ( q.length < 2 ) {
			return;
		}
		const mine = ++asked;
		status( line, __( 'Searching…', 'vocalstack' ) );
		try {
			const { hits = [], absentWords = [] } = await api( config, 'widgets/search', { params: { ticket: config.ticket, q } } );
			if ( mine !== asked ) {
				return;
			}
			show( hits );
			const found = hits.length
				? /* translators: %d: number of results */ sprintf( _n( '%d result. Choose one to hear it.', '%d results. Choose one to hear it.', hits.length, 'vocalstack' ), hits.length )
				: __( 'Nothing was found.', 'vocalstack' );
			// The words no line holds: a misspelling, or a name never said.
			const absent = absentWords.length ? ' ' + sprintf( /* translators: %s: words, comma separated */ __( 'No line mentions: %s.', 'vocalstack' ), absentWords.join( ', ' ) ) : '';
			status( line, found + absent );
		} catch ( error ) {
			if ( mine === asked ) {
				show( [] );
				status( line, error.message, true );
			}
		}
	} );
} );
