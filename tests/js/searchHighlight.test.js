/**
 * Search hits mark the words searched for from VocalStack's UTF-16 ranges,
 * as text, never markup.
 */
import { highlight, pieces } from '../../assets/src/widgets/search/highlight';

describe( 'pieces', () => {
	it( 'splits the text at the matches', () => {
		expect( pieces( 'We unplugged the server.', [ [ 17, 23 ] ] ) ).toEqual( [
			{ text: 'We unplugged the ', mark: false },
			{ text: 'server', mark: true },
			{ text: '.', mark: false },
		] );
	} );

	it( 'ignores bad, overlapping and out-of-range pairs', () => {
		expect( pieces( 'abcdef', [ [ 4, 99 ], [ 'x', 1 ], [ 0, 2 ], [ 1, 3 ], [ 5, 5 ] ] ) ).toEqual( [
			{ text: 'abc', mark: true },
			{ text: 'd', mark: false },
			{ text: 'ef', mark: true },
		] );
		expect( pieces( 'abc', undefined ) ).toEqual( [ { text: 'abc', mark: false } ] );
	} );

	it( 'counts UTF-16 units', () => {
		expect( pieces( '😀abc', [ [ 2, 5 ] ] ) ).toEqual( [
			{ text: '😀', mark: false },
			{ text: 'abc', mark: true },
		] );
	} );
} );

describe( 'highlight', () => {
	it( 'puts the text in as text', () => {
		const el = document.createElement( 'span' );
		highlight( el, '<img src=x onerror=alert(1)> said', [ [ 29, 33 ] ] );
		expect( el.querySelector( 'img' ) ).toBeNull();
		expect( el.querySelector( 'mark' ).textContent ).toBe( 'said' );
		expect( el.textContent ).toBe( '<img src=x onerror=alert(1)> said' );
	} );
} );
