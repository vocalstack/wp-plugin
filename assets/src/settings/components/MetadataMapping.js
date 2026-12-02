/**
 * Settings → Transcription → Metadata and tags: where each of a file's
 * VocalStack metadata fields comes from on the site, and which taxonomies
 * become its tags.
 */
import { Button, CheckboxControl, SelectControl, TextControl } from '@wordpress/components';
import { __ } from '@wordpress/i18n';

export const SYSTEM_FIELDS = [
	[ 'recordedAt', __( 'Recorded', 'vocalstack' ) ],
	[ 'location', __( 'Location', 'vocalstack' ) ],
	[ 'event', __( 'Event', 'vocalstack' ) ],
	[ 'description', __( 'Description', 'vocalstack' ) ],
	[ 'externalId', __( 'External id', 'vocalstack' ) ],
	[ 'externalUrl', __( 'External link', 'vocalstack' ) ],
	[ 'episode', __( 'Episode', 'vocalstack' ) ],
	[ 'license', __( 'License', 'vocalstack' ) ],
];

const SOURCES = [
	[ '', __( 'Not sent', 'vocalstack' ) ],
	[ 'id', __( 'File: ID', 'vocalstack' ) ],
	[ 'title', __( 'File: title', 'vocalstack' ) ],
	[ 'caption', __( 'File: caption', 'vocalstack' ) ],
	[ 'description', __( 'File: description', 'vocalstack' ) ],
	[ 'date', __( 'File: upload date', 'vocalstack' ) ],
	[ 'file_url', __( 'File: address', 'vocalstack' ) ],
	[ 'attachment_page', __( 'File: attachment page', 'vocalstack' ) ],
	[ 'meta:', __( 'File: custom field…', 'vocalstack' ) ],
	[ 'parent_id', __( 'Post: ID', 'vocalstack' ) ],
	[ 'parent_title', __( 'Post: title', 'vocalstack' ) ],
	[ 'parent_excerpt', __( 'Post: excerpt', 'vocalstack' ) ],
	[ 'parent_permalink', __( 'Post: permalink', 'vocalstack' ) ],
	[ 'parent_date', __( 'Post: publish date', 'vocalstack' ) ],
	[ 'parent_meta:', __( 'Post: custom field…', 'vocalstack' ) ],
	[ 'text:', __( 'Fixed text…', 'vocalstack' ) ],
].map( ( [ value, label ] ) => ( { value, label } ) );

const split = ( source ) => {
	const at = source.indexOf( ':' );
	return at < 0 ? [ source, null ] : [ source.slice( 0, at + 1 ), source.slice( at + 1 ) ];
};

function SourcePicker( { label, value, onChange, hideLabel = false } ) {
	const [ kind, rest ] = split( value ?? '' );
	return (
		<div className="vsa-mapping__source">
			<SelectControl label={ label } hideLabelFromVision={ hideLabel } value={ kind } options={ SOURCES } onChange={ ( k ) => onChange( k.endsWith( ':' ) ? k + ( rest ?? '' ) : k ) } __nextHasNoMarginBottom />
			{ rest !== null && (
				<TextControl
					label={ kind === 'text:' ? __( 'Text', 'vocalstack' ) : __( 'Custom field name', 'vocalstack' ) }
					hideLabelFromVision
					placeholder={ kind === 'text:' ? __( 'Text', 'vocalstack' ) : __( 'Custom field name', 'vocalstack' ) }
					value={ rest }
					onChange={ ( v ) => onChange( kind + v ) }
					__nextHasNoMarginBottom
				/>
			) }
		</div>
	);
}

/**
 * @param {Object}   props
 * @param {Object}   props.settings   The plugin's settings.
 * @param {Function} props.onChange   `( name, value )` for one setting.
 * @param {Object[]} props.taxonomies `[{ name, label }]` the site has.
 */
export default function MetadataMapping( { settings, onChange, taxonomies } ) {
	const map = settings.metadata ?? {};
	const custom = settings.metadata_custom ?? [];
	const chosen = settings.tag_taxonomies ?? [];
	const setCustom = ( i, patch ) => onChange( 'metadata_custom', custom.map( ( row, j ) => ( j === i ? { ...row, ...patch } : row ) ) );

	return (
		<div className="vsa-mapping">
			<p className="vsa-muted">
				{ __( 'Sent with each new transcription of a Media Library file, and sent again when the file or the post it is attached to is saved with changed values. “Post” is the post the file is attached to. A value cleared here or on the site is cleared in VocalStack; fields and tags set in VocalStack itself are left alone.', 'vocalstack' ) }
			</p>
			{ SYSTEM_FIELDS.map( ( [ key, label ] ) => (
				<SourcePicker key={ key } label={ label } value={ map[ key ] ?? '' } onChange={ ( v ) => onChange( 'metadata', { ...map, [ key ]: v } ) } />
			) ) }
			<p className="vsa-muted">
				{ __( 'The external id must be unique in your VocalStack workspace. The file ID is unique on this site; if several sites share one workspace, map another field or change it with the vocalstack_metadata filter.', 'vocalstack' ) }
			</p>

			<h3>{ __( 'Your own fields', 'vocalstack' ) }</h3>
			<p className="vsa-muted">{ __( 'Sent under the field’s key; VocalStack adds a field it does not have yet. Keys are letters, digits and _, starting with a letter.', 'vocalstack' ) }</p>
			{ custom.map( ( row, i ) => (
				<div key={ i } className="vsa-mapping__row">
					<TextControl label={ __( 'Key', 'vocalstack' ) } value={ row.key } maxLength={ 40 } onChange={ ( v ) => setCustom( i, { key: v } ) } __nextHasNoMarginBottom />
					<SourcePicker label={ __( 'From', 'vocalstack' ) } value={ row.source } onChange={ ( v ) => setCustom( i, { source: v } ) } />
					<Button variant="tertiary" isDestructive onClick={ () => onChange( 'metadata_custom', custom.filter( ( _, j ) => j !== i ) ) }>
						{ __( 'Remove', 'vocalstack' ) }
					</Button>
				</div>
			) ) }
			<div>
				<Button variant="secondary" size="compact" disabled={ custom.length >= 30 } onClick={ () => onChange( 'metadata_custom', [ ...custom, { key: '', source: 'meta:' } ] ) }>
					{ __( 'Add a field', 'vocalstack' ) }
				</Button>
			</div>

			<h3>{ __( 'Tags', 'vocalstack' ) }</h3>
			<p className="vsa-muted">{ __( 'The terms of these taxonomies, on the file and on its post, become the transcription’s tags. A tag VocalStack does not have yet is made.', 'vocalstack' ) }</p>
			{ taxonomies.map( ( t ) => (
				<CheckboxControl
					key={ t.name }
					label={ t.label }
					checked={ chosen.includes( t.name ) }
					onChange={ ( on ) => onChange( 'tag_taxonomies', on ? [ ...chosen, t.name ] : chosen.filter( ( n ) => n !== t.name ) ) }
					__nextHasNoMarginBottom
				/>
			) ) }
		</div>
	);
}
