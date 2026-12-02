/**
 * A transcription's metadata: the workspace's fields (VocalStack's eight
 * system fields and the workspace's own), read and changed here. Only the
 * fields changed are sent; an emptied field is cleared.
 */
import { Button, FormTokenField, Notice, SelectControl, Spinner, TextControl, TextareaControl, ToggleControl } from '@wordpress/components';
import { useEffect, useState } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { errorMessage, seg, vs } from '../lib/api';
import { metadataPatch, valueOf } from '../lib/metadata';
import { ErrorNotice } from './ui';

let fieldsPromise = null;

/**
 * The workspace's metadata fields, in their order; asked once per page.
 *
 * @param {boolean} fresh Ask again.
 */
export function loadMetadataFields( fresh = false ) {
	if ( fresh || ! fieldsPromise ) {
		fieldsPromise = vs( 'metadata-fields' )
			.then( ( r ) => ( r.fields ?? [] ).slice().sort( ( a, b ) => a.position - b.position ) )
			.catch( ( e ) => {
				fieldsPromise = null;
				throw e;
			} );
	}
	return fieldsPromise;
}

function FieldInput( { field, value, onChange } ) {
	const common = { label: field.label, __nextHasNoMarginBottom: true };
	switch ( field.type ) {
		case 'long_text':
			return <TextareaControl { ...common } value={ value ?? '' } onChange={ onChange } rows={ 3 } />;
		case 'boolean':
			return <ToggleControl { ...common } checked={ Boolean( value ) } onChange={ onChange } />;
		case 'choice':
			return <SelectControl { ...common } value={ value ?? '' } options={ [ { value: '', label: '—' }, ...field.options.map( ( o ) => ( { value: o, label: o } ) ) ] } onChange={ onChange } />;
		case 'multi_choice':
			return <FormTokenField label={ field.label } value={ Array.isArray( value ) ? value : [] } suggestions={ field.options } onChange={ onChange } __experimentalExpandOnFocus __nextHasNoMarginBottom />;
		case 'number':
			return <TextControl { ...common } type="number" value={ value ?? '' } onChange={ onChange } />;
		case 'link':
			return <TextControl { ...common } type="url" value={ value ?? '' } onChange={ onChange } />;
		case 'date':
		case 'datetime':
			return <TextControl { ...common } value={ value ?? '' } placeholder={ field.type === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DDTHH:MM:SSZ' } onChange={ onChange } />;
		default:
			return <TextControl { ...common } value={ value ?? '' } onChange={ onChange } />;
	}
}

/**
 * @param {Object}   props
 * @param {Object}   props.transcription The transcription (`id`, `metadata`).
 * @param {Function} props.onSaved       Called with the transcription after a save.
 */
export default function TranscriptionMetadata( { transcription, onSaved } ) {
	const [ fields, setFields ] = useState( null );
	const [ values, setValues ] = useState( {} );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	const [ saved, setSaved ] = useState( false );

	useEffect( () => {
		loadMetadataFields().then( setFields, ( e ) => setError( errorMessage( e ) ) );
	}, [] );

	if ( ! fields ) return error ? <ErrorNotice error={ error } /> : <Spinner />;

	const metadata = transcription.metadata ?? {};
	const patch = metadataPatch( fields, metadata, values );
	const changed = Object.keys( patch ).length > 0;

	const save = async () => {
		setBusy( true );
		setError( '' );
		setSaved( false );
		try {
			const t = await vs( `transcriptions/${ seg( transcription.id ) }`, { method: 'PATCH', data: { metadata: patch } } );
			setValues( {} );
			onSaved( t );
			setSaved( true );
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( false );
		}
	};

	return (
		<div className="vsa-form vsa-narrow">
			<p className="vsa-muted">
				{ __( 'Fields marked public are shown to listeners on share links; the others stay private to your workspace. Files from the Media Library get theirs from Settings → Transcription → Metadata and tags whenever the file or its post is saved.', 'vocalstack' ) }
			</p>
			{ fields.map( ( field ) => (
				<div key={ field.id }>
					<FieldInput
						field={ field }
						value={ field.key in values ? values[ field.key ] : valueOf( metadata, field ) }
						onChange={ ( v ) => setValues( ( prev ) => ( { ...prev, [ field.key ]: v } ) ) }
					/>
					{ field.public && <span className="vsa-muted">{ __( 'Public', 'vocalstack' ) }</span> }
				</div>
			) ) }
			<ErrorNotice error={ error } />
			{ saved && <Notice status="success" onRemove={ () => setSaved( false ) }>{ __( 'Details saved.', 'vocalstack' ) }</Notice> }
			<div>
				<Button variant="primary" onClick={ save } isBusy={ busy } disabled={ busy || ! changed }>
					{ __( 'Save details', 'vocalstack' ) }
				</Button>
			</div>
		</div>
	);
}
