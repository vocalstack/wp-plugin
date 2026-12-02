/**
 * A transcription's metadata as the Details tab edits it.
 */

export const valueOf = ( metadata, field ) => ( field.system ? metadata?.[ field.key ] : metadata?.custom?.[ field.key ] );

const empty = ( v ) => v === undefined || v === null || v === '' || ( Array.isArray( v ) && ! v.length );

const same = ( a, b ) => ( empty( a ) && empty( b ) ) || JSON.stringify( a ) === JSON.stringify( b );

/**
 * The MetadataPatch from the saved metadata to the form's values.
 *
 * @param {Object[]} fields   The workspace's fields.
 * @param {Object}   metadata The saved metadata.
 * @param {Object}   values   The form, by field key.
 */
export function metadataPatch( fields, metadata, values ) {
	const patch = {};
	const custom = {};
	for ( const field of fields ) {
		if ( ! ( field.key in values ) ) continue;
		let next = values[ field.key ];
		if ( field.type === 'number' && ! empty( next ) ) next = Number( next );
		if ( same( valueOf( metadata, field ), next ) ) continue;
		const sent = empty( next ) ? null : next;
		if ( field.system ) patch[ field.key ] = sent;
		else custom[ field.key ] = sent;
	}
	if ( Object.keys( custom ).length ) patch.custom = custom;
	return patch;
}
