/**
 * A transcription's own widget generator: the shortcode for a player, a
 * transcript, a summary, a download or a clip of this transcription, with the
 * options that apply and a preview.
 * The Widgets tab makes the same shortcodes from a blank start.
 */
import { Notice, SelectControl } from '@wordpress/components';
import { useMemo, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { navigate } from '../lib/router';
import { defaultsFor, Field, Preview, schemaFor, shortcodeFor, TYPES } from '../screens/WidgetsScreen';
import { CopyField } from './ui';

/** What the widget plays is this transcription: those options are not asked. */
const FIXED = [ 'source', 'id', 'tag' ];

/**
 * @param {Object} props
 * @param {string} props.transcriptionId The transcription.
 * @param {number} [props.attachmentId]  Its Media Library file, when this site made it from one.
 * @param {boolean} [props.video]        It has a picture the Player can show (offer "Show the video").
 */
export default function TranscriptionWidget( { transcriptionId, attachmentId, video = false } ) {
	// A Media Library file is played from this site; anything else from VocalStack.
	const target = useMemo(
		() => ( {
			player: attachmentId ? { source: 'media', id: String( attachmentId ) } : { source: 'transcription', id: transcriptionId },
			// The transcript widget reads the transcript saved with a Media Library file.
			transcript: attachmentId ? { id: String( attachmentId ) } : null,
			summary: attachmentId ? { source: 'media', id: String( attachmentId ) } : { source: 'transcription', id: transcriptionId },
			download: attachmentId ? { source: 'media', id: String( attachmentId ) } : { source: 'transcription', id: transcriptionId },
			clip: attachmentId ? { source: 'media', id: String( attachmentId ) } : { source: 'transcription', id: transcriptionId },
		} ),
		[ transcriptionId, attachmentId ]
	);
	const types = TYPES.filter( ( t ) => target[ t.value ] );
	const [ type, setType ] = useState( 'player' );
	const [ options, setOptions ] = useState( {} );

	const values = { ...defaultsFor( type ), ...options, ...target[ type ] };
	const shortcode = shortcodeFor( type, values );
	const info = types.find( ( t ) => t.value === type );
	const choose = ( next ) => {
		setType( next );
		setOptions( {} );
	};

	return (
		<div className="vsa-widgets vsa-embed">
			<div className="vsa-form">
				<SelectControl
					label={ __( 'Widget', 'vocalstack' ) }
					value={ type }
					options={ types.map( ( { value, label } ) => ( { value, label } ) ) }
					onChange={ choose }
					help={ info?.help }
					__nextHasNoMarginBottom
				/>
				{ Object.entries( schemaFor( type ) )
					.filter( ( [ name ] ) => ! FIXED.includes( name ) && ( name !== 'video' || video ) )
					.map( ( [ name, spec ] ) => (
						<Field
							key={ `${ type }:${ name }` }
							type={ type }
							name={ name }
							spec={ spec }
							value={ values[ name ] }
							values={ values }
							roles={ [] }
							languages={ [] }
							onChange={ ( v ) => setOptions( ( prev ) => ( { ...prev, [ name ]: v } ) ) }
						/>
					) ) }
			</div>
			<div className="vsa-widgets__side">
				<div>
					<h3>{ __( 'Shortcode', 'vocalstack' ) }</h3>
					<CopyField value={ shortcode } label={ __( 'Shortcode', 'vocalstack' ) } />
					<p className="vsa-muted">
						{ /* translators: %s: block name */ sprintf( __( 'Paste it into a page or post. In the block editor, the “%s” block does the same.', 'vocalstack' ), info?.label ) }{ ' ' }
						<a
							href="#/widgets"
							onClick={ ( e ) => {
								e.preventDefault();
								navigate( '/widgets' );
							} }
						>
							{ __( 'All widgets and styling', 'vocalstack' ) }
						</a>
					</p>
					{ type === 'player' && values.source === 'transcription' && (
						<Notice status="info" isDismissible={ false }>
							{ __( 'A page with this player lets its visitors hear this transcription and read its transcript.', 'vocalstack' ) }
						</Notice>
					) }
				</div>
				<div>
					<h3>{ __( 'Preview', 'vocalstack' ) }</h3>
					<Preview type={ type } values={ values } />
				</div>
			</div>
		</div>
	);
}
