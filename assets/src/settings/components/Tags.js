/**
 * A transcription's tags: the account's tags on it, added and removed here.
 * A tag groups transcriptions for the list's filter and for the search and
 * playlist widgets, which show only what carries the tag they name.
 */
import { Button, SelectControl, TextControl } from '@wordpress/components';
import { useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { closeSmall } from '@wordpress/icons';
import { loadTags, useTags } from '../lib/account';
import { errorMessage, seg, vs } from '../lib/api';
import { ErrorNotice } from './ui';

const NEW = '__new__';

/**
 * @param {Object}   props
 * @param {Object}   props.transcription The transcription (`id`, `tags`).
 * @param {Function} props.onChange      Called after its tags changed.
 */
export default function TranscriptionTags( { transcription, onChange } ) {
	const known = useTags();
	const [ made, setMade ] = useState( [] );
	const [ pick, setPick ] = useState( '' );
	const [ name, setName ] = useState( '' );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );

	const all = [ ...known, ...made.filter( ( m ) => ! known.some( ( k ) => k.id === m.id ) ) ];
	const mine = transcription.tags ?? [];
	const has = ( tag ) => mine.some( ( t ) => ( t.id ?? t.name ) === tag.id || t.name === tag.name );
	const free = all.filter( ( t ) => ! has( t ) );

	const run = async ( work ) => {
		setBusy( true );
		setError( '' );
		try {
			await work();
			await onChange();
		} catch ( e ) {
			setError( errorMessage( e ) );
		} finally {
			setBusy( false );
		}
	};

	const put = ( tagId, add ) =>
		vs( `tags/${ seg( tagId ) }/transcriptions`, { method: 'POST', data: add ? { add: [ transcription.id ] } : { remove: [ transcription.id ] } } );

	const add = () =>
		run( async () => {
			if ( pick === NEW ) {
				const tag = await vs( 'tags', { method: 'POST', data: { name: name.trim() } } );
				setMade( ( m ) => [ ...m, tag ] );
				loadTags( true );
				await put( tag.id, true );
				setName( '' );
			} else {
				await put( pick, true );
			}
			setPick( '' );
		} );

	const remove = ( tag ) => {
		const id = tag.id ?? all.find( ( t ) => t.name === tag.name )?.id;
		if ( id ) run( () => put( id, false ) );
	};

	return (
		<div className="vsa-tags">
			<span className="vsa-tags__label">{ __( 'Tags', 'vocalstack' ) }</span>
			{ mine.map( ( tag ) => (
				<span key={ tag.id ?? tag.name } className={ `vsa-tag is-${ tag.color ?? 'blue' }` }>
					{ tag.name }
					<Button
						icon={ closeSmall }
						size="small"
						disabled={ busy }
						/* translators: %s: tag name */
						label={ sprintf( __( 'Remove the tag %s', 'vocalstack' ), tag.name ) }
						onClick={ () => remove( tag ) }
					/>
				</span>
			) ) }
			<SelectControl
				className="vsa-filter"
				label={ __( 'Add a tag', 'vocalstack' ) }
				hideLabelFromVision
				value={ pick }
				options={ [
					{ value: '', label: __( 'Add a tag…', 'vocalstack' ) },
					...free.map( ( t ) => ( { value: t.id, label: t.name } ) ),
					{ value: NEW, label: __( 'New tag…', 'vocalstack' ) },
				] }
				onChange={ setPick }
				disabled={ busy }
				__nextHasNoMarginBottom
			/>
			{ pick === NEW && (
				<TextControl
					label={ __( 'New tag name', 'vocalstack' ) }
					hideLabelFromVision
					placeholder={ __( 'Tag name', 'vocalstack' ) }
					value={ name }
					maxLength={ 40 }
					onChange={ setName }
					onKeyDown={ ( e ) => e.key === 'Enter' && name.trim() && ! busy && add() }
					__nextHasNoMarginBottom
				/>
			) }
			{ pick && (
				<Button variant="secondary" size="compact" onClick={ add } isBusy={ busy } disabled={ busy || ( pick === NEW && ! name.trim() ) }>
					{ __( 'Add', 'vocalstack' ) }
				</Button>
			) }
			<ErrorNotice error={ error } onRemove={ () => setError( '' ) } />
		</div>
	);
}
