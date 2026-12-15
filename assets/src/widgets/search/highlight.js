/**
 * A search hit's text with the words searched for marked.
 *
 * VocalStack sends where they are as `[start, end)` pairs in UTF-16 code
 * units (JavaScript string indexes). The text goes in as text nodes only, so
 * nothing in it is read as markup.
 */

/**
 * The pieces of `text`: `{ text, mark }`, in order.
 *
 * @param {string} text    The hit's text.
 * @param {Array}  matches `[start, end)` pairs.
 * @return {Array<{text: string, mark: boolean}>} The pieces.
 */
export function pieces( text, matches ) {
	const ranges = ( Array.isArray( matches ) ? matches : [] )
		.filter( ( m ) => Array.isArray( m ) && Number.isInteger( m[ 0 ] ) && Number.isInteger( m[ 1 ] ) )
		.map( ( [ a, b ] ) => [ Math.max( 0, a ), Math.min( text.length, b ) ] )
		.filter( ( [ a, b ] ) => b > a )
		.sort( ( x, y ) => x[ 0 ] - y[ 0 ] );
	const out = [];
	let at = 0;
	ranges.forEach( ( [ a, b ] ) => {
		if ( b <= at ) {
			return; // Inside one already marked.
		}
		const from = Math.max( a, at );
		if ( from > at ) {
			out.push( { text: text.slice( at, from ), mark: false } );
		}
		const last = out[ out.length - 1 ];
		if ( last?.mark && from === at ) {
			last.text += text.slice( from, b ); // Touching ranges make one mark.
		} else {
			out.push( { text: text.slice( from, b ), mark: true } );
		}
		at = b;
	} );
	if ( at < text.length ) {
		out.push( { text: text.slice( at ), mark: false } );
	}
	return out;
}

/**
 * Fill an element with the text, the matches in `<mark>`.
 *
 * @param {HTMLElement} el      The element.
 * @param {string}      text    The hit's text.
 * @param {Array}       matches `[start, end)` pairs.
 */
export function highlight( el, text, matches ) {
	el.replaceChildren(
		...pieces( text, matches ).map( ( p ) => {
			if ( ! p.mark ) {
				return document.createTextNode( p.text );
			}
			const mark = document.createElement( 'mark' );
			mark.className = 'vocalstack-search__match';
			mark.textContent = p.text;
			return mark;
		} )
	);
}
