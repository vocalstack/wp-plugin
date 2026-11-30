/**
 * The edit screen of the read-only widget blocks (search, playlist, summary,
 * download, clip): a few inspector controls from a list of fields, and the
 * server's render as the preview.
 */
import { useBlockProps } from '@wordpress/block-editor';
import { Placeholder } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import { InspectorControls, MediaPicker, PanelBody, Preview, SelectControl, TextControl, ToggleControl } from './controls';

const SOURCES = [
	{ value: 'media', label: __( 'A Media Library file', 'vocalstack' ) },
	{ value: 'transcription', label: __( 'A VocalStack transcription', 'vocalstack' ) },
];

function Control( { field, attributes, setAttributes } ) {
	const value = attributes[ field.key ];
	const set = ( next ) => setAttributes( { [ field.key ]: next } );
	if ( field.kind === 'source' ) {
		return <SelectControl label={ __( 'Of', 'vocalstack' ) } value={ value } options={ SOURCES } onChange={ ( source ) => setAttributes( { source, id: '' } ) } __nextHasNoMarginBottom />;
	}
	if ( field.kind === 'id' ) {
		return attributes.source === 'media' ? (
			<MediaPicker value={ value } onChange={ set } />
		) : (
			<TextControl label={ __( 'Transcription id', 'vocalstack' ) } value={ value } onChange={ ( id ) => set( id.trim() ) } help={ __( 'From the transcription’s Widget tab on the VocalStack page.', 'vocalstack' ) } __nextHasNoMarginBottom />
		);
	}
	if ( field.kind === 'toggle' ) {
		return <ToggleControl label={ field.label } checked={ Boolean( value ) } onChange={ set } help={ field.help } __nextHasNoMarginBottom />;
	}
	if ( field.kind === 'number' ) {
		return <TextControl label={ field.label } type="number" min={ 0 } value={ String( value ?? 0 ) } onChange={ ( n ) => set( Math.max( 0, parseInt( n, 10 ) || 0 ) ) } help={ field.help } __nextHasNoMarginBottom />;
	}
	return <TextControl label={ field.label } value={ value ?? '' } onChange={ set } help={ field.help } __nextHasNoMarginBottom />;
}

/**
 * A block's edit component.
 *
 * @param {Object}   metadata      The block's block.json.
 * @param {Object}   options
 * @param {string}   options.icon  A Dashicon for the placeholder.
 * @param {Array}    options.fields `{ key, kind, label, help }`; kinds: text, toggle, number, source, id.
 * @param {Function} options.ready Whether the attributes are enough to render.
 * @param {string}   options.hint  What to do when they are not.
 * @return {Function} The edit component.
 */
export function simpleEdit( metadata, { icon, fields, ready, hint } ) {
	return function Edit( { attributes, setAttributes } ) {
		const controls = fields.map( ( field ) => <Control key={ field.key } field={ field } attributes={ attributes } setAttributes={ setAttributes } /> );
		return (
			<div { ...useBlockProps() }>
				<InspectorControls>
					<PanelBody title={ __( 'Settings', 'vocalstack' ) }>{ controls }</PanelBody>
				</InspectorControls>
				{ ready( attributes ) ? (
					<Preview block={ metadata.name } attributes={ attributes } />
				) : (
					<Placeholder icon={ icon } label={ metadata.title } instructions={ hint }>
						{ fields.some( ( f ) => f.kind === 'id' ) && attributes.source === 'media' && <MediaPicker value={ attributes.id } onChange={ ( id ) => setAttributes( { id } ) } /> }
					</Placeholder>
				) }
			</div>
		);
	};
}
