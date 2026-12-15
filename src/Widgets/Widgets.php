<?php
/**
 * The public widgets' configuration: defaults, options, and what is signed.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Widgets;

use VocalStack\WP\Settings;

defined( 'ABSPATH' ) || exit;

/**
 * One description of each widget's options, shared by its shortcode, its
 * block, the admin shortcode generator and the signed ticket.
 *
 * Types: `player`, `record`, `upload` (and `transcript`, which predates them),
 * and the read-only ones made from what is already transcribed: `search`,
 * `playlist`, `summary`, `download` and `clip`.
 */
final class Widgets {

	/**
	 * Each widget's options with their defaults and kinds (`bool`, `int`, `string`, `enum:a|b`).
	 *
	 * @return array<string, array<string, array{default: mixed, type: string}>>
	 */
	public static function schema(): array {
		$access = 'enum:|everyone|logged_in|roles|nobody';
		return array(
			'player'   => array(
				'source'     => array(
					'default' => 'media',
					'type'    => 'enum:media|transcription|broadcast',
				),
				'id'         => array(
					'default' => '',
					'type'    => 'string',
				),
				// A video plays as video (a Media Library video, the stored video of a
				// VocalStack transcription, or its YouTube video); off plays its sound only.
				'video'      => array(
					'default' => true,
					'type'    => 'bool',
				),
				'transcript' => array(
					'default' => true,
					'type'    => 'bool',
				),
				'timestamps' => array(
					'default' => true,
					'type'    => 'bool',
				),
				'speakers'   => array(
					'default' => true,
					'type'    => 'bool',
				),
				'title'      => array(
					'default' => '',
					'type'    => 'string',
				),
				// Set for a player a search hit or playlist item opens: it plays only while the transcription carries this tag.
				'tag'        => array(
					'default' => '',
					'type'    => 'string',
				),
				// Listening languages: '' offers the site's list; codes narrow it.
				'languages'  => array(
					'default' => '',
					'type'    => 'string',
				),
			),
			'record'   => array(
				'sources'          => array(
					'default' => 'mic',
					'type'    => 'string',
				),
				'title'            => array(
					'default' => '',
					'type'    => 'string',
				),
				'language'         => array(
					'default' => '',
					'type'    => 'string',
				),
				'speakers'         => array(
					'default' => '',
					'type'    => 'enum:|off|auto|on',
				),
				'maxRecordMinutes' => array(
					'default' => 0,
					'type'    => 'int',
				),
				// Recording always needs a logged-in user.
				'access'           => array(
					'default' => '',
					'type'    => 'enum:|logged_in|roles|nobody',
				),
				'roles'            => array(
					'default' => '',
					'type'    => 'string',
				),
				'label'            => array(
					'default' => '',
					'type'    => 'string',
				),
			),
			'upload'   => array(
				'title'       => array(
					'default' => '',
					'type'    => 'string',
				),
				'accept'      => array(
					'default' => 'audio,video',
					'type'    => 'string',
				),
				'language'    => array(
					'default' => '',
					'type'    => 'string',
				),
				'transcript'  => array(
					'default' => true,
					'type'    => 'bool',
				),
				'maxUploadMb' => array(
					'default' => 0,
					'type'    => 'int',
				),
				'access'      => array(
					'default' => '',
					'type'    => $access,
				),
				'roles'       => array(
					'default' => '',
					'type'    => 'string',
				),
				'label'       => array(
					'default' => '',
					'type'    => 'string',
				),
			),
			// Search what was said in the transcriptions that carry one tag: the tag is what the site publishes.
			'search'   => array(
				'tag'         => array(
					'default' => '',
					'type'    => 'string',
				),
				'title'       => array(
					'default' => '',
					'type'    => 'string',
				),
				'placeholder' => array(
					'default' => '',
					'type'    => 'string',
				),
				// Also search by meaning (VocalStack's vector search), within the site's hourly budget.
				'meaning'     => array(
					'default' => false,
					'type'    => 'bool',
				),
				'limit'       => array(
					'default' => 0,
					'type'    => 'int',
				),
				// A result with a video plays as video (as the Player's option).
				'video'       => array(
					'default' => true,
					'type'    => 'bool',
				),
			),
			// The transcriptions that carry one tag, each playable in place.
			'playlist' => array(
				'tag'        => array(
					'default' => '',
					'type'    => 'string',
				),
				'title'      => array(
					'default' => '',
					'type'    => 'string',
				),
				'limit'      => array(
					'default' => 0,
					'type'    => 'int',
				),
				// An item with a video plays as video (as the Player's option).
				'video'      => array(
					'default' => true,
					'type'    => 'bool',
				),
				'transcript' => array(
					'default' => true,
					'type'    => 'bool',
				),
				'timestamps' => array(
					'default' => true,
					'type'    => 'bool',
				),
				'speakers'   => array(
					'default' => true,
					'type'    => 'bool',
				),
			),
			// VocalStack's title and summary of one transcription.
			'summary'  => array(
				'source'  => array(
					'default' => 'media',
					'type'    => 'enum:media|transcription',
				),
				'id'      => array(
					'default' => '',
					'type'    => 'string',
				),
				'heading' => array(
					'default' => true,
					'type'    => 'bool',
				),
			),
			// Links to a transcription's transcript as files.
			'download' => array(
				'source'  => array(
					'default' => 'media',
					'type'    => 'enum:media|transcription',
				),
				'id'      => array(
					'default' => '',
					'type'    => 'string',
				),
				'formats' => array(
					'default' => 'txt,srt,vtt,pdf',
					'type'    => 'string',
				),
				'title'   => array(
					'default' => '',
					'type'    => 'string',
				),
			),
			// A quoted stretch of a transcription with its audio.
			'clip'     => array(
				'source' => array(
					'default' => 'media',
					'type'    => 'enum:media|transcription',
				),
				'id'     => array(
					'default' => '',
					'type'    => 'string',
				),
				'start'  => array(
					'default' => '',
					'type'    => 'string',
				),
				'end'    => array(
					'default' => '',
					'type'    => 'string',
				),
				'cite'   => array(
					'default' => '',
					'type'    => 'string',
				),
			),
		);
	}

	/** The formats the download widget may offer visitors. */
	const DOWNLOAD_FORMATS = array( 'txt', 'md', 'srt', 'vtt', 'pdf' );

	/**
	 * The download widget's formats, kept to the ones visitors may have.
	 *
	 * @param string $value Comma-separated, such as `txt,srt`.
	 * @return list<string>
	 */
	public static function download_formats( string $value ): array {
		$asked = array_map( 'strtolower', array_filter( array_map( 'trim', explode( ',', $value ) ) ) );
		return array_values( array_intersect( self::DOWNLOAD_FORMATS, $asked ) );
	}

	/**
	 * A time written as `90`, `1:30` or `1:02:03`, in seconds; null when it is not one.
	 *
	 * @param string $value The time.
	 */
	public static function seconds( string $value ): ?float {
		$value = trim( $value );
		if ( ! preg_match( '/^\d+(\.\d+)?(:\d{1,2}(\.\d+)?){0,2}$/', $value ) ) {
			return null;
		}
		$total = 0.0;
		foreach ( explode( ':', $value ) as $part ) {
			$total = $total * 60 + (float) $part;
		}
		return $total;
	}

	/**
	 * A widget's options, from shortcode or block attributes, with defaults filled
	 * in and every value coerced to its kind. Unknown keys are dropped.
	 *
	 * Attribute names are accepted in camelCase (blocks) or snake_case (shortcodes).
	 *
	 * @param string               $type  Widget type.
	 * @param array<string, mixed> $input Attributes.
	 * @return array<string, mixed>
	 */
	public static function options( string $type, array $input ): array {
		$schema = self::schema()[ $type ] ?? array();
		$normal = array();
		foreach ( $input as $key => $value ) {
			$normal[ lcfirst( str_replace( ' ', '', ucwords( str_replace( array( '_', '-' ), ' ', (string) $key ) ) ) ) ] = $value;
			$normal[ (string) $key ] = $value;
		}
		// Players saved before 0.4.0 say `source="recording"`: the id beside it is played as a transcription.
		if ( 'player' === $type && 'recording' === ( $normal['source'] ?? null ) ) {
			$normal['source'] = 'transcription';
		}
		$out = array();
		foreach ( $schema as $key => $spec ) {
			$value = $normal[ $key ] ?? $normal[ strtolower( $key ) ] ?? $spec['default'];
			if ( 'bool' === $spec['type'] ) {
				$value = is_bool( $value ) ? $value : filter_var( $value, FILTER_VALIDATE_BOOLEAN );
			} elseif ( 'int' === $spec['type'] ) {
				$value = max( 0, (int) $value );
			} elseif ( str_starts_with( $spec['type'], 'enum:' ) ) {
				$allowed = explode( '|', substr( $spec['type'], 5 ) );
				$value   = in_array( (string) $value, $allowed, true ) ? (string) $value : $spec['default'];
			} else {
				$value = sanitize_text_field( (string) $value );
			}
			$out[ $key ] = $value;
		}
		if ( isset( $out['roles'] ) ) {
			$out['roles'] = array_values( array_filter( array_map( 'trim', explode( ',', (string) $out['roles'] ) ) ) );
		}
		if ( isset( $out['sources'] ) ) {
			$out['sources'] = self::record_sources( (string) $out['sources'] );
		}
		return $out;
	}

	/**
	 * The record widget's audio sources: `mic`, `tab`, and `stream:<url>` (the
	 * site owner's stream, which VocalStack pulls).
	 *
	 * @param string $value Comma-separated, such as `mic,tab`.
	 * @return list<string>
	 */
	public static function record_sources( string $value ): array {
		$out = array();
		foreach ( array_filter( array_map( 'trim', explode( ',', $value ) ) ) as $source ) {
			if ( in_array( $source, array( 'mic', 'tab' ), true ) ) {
				$out[] = $source;
			} elseif ( str_starts_with( $source, 'stream:' ) ) {
				// VocalStack's servers fetch the stream, not this site, so only its form is checked here.
				$url = esc_url_raw( substr( $source, 7 ), array( 'http', 'https', 'rtmp', 'rtmps' ) );
				if ( '' !== $url && filter_var( $url, FILTER_VALIDATE_URL ) ) {
					$out[] = 'stream:' . $url;
				}
			}
		}
		return $out ? array_values( array_unique( $out ) ) : array( 'mic' );
	}

	/**
	 * The ticket a widget's browser code sends back: its type and options, signed.
	 *
	 * @param string               $type    Widget type.
	 * @param array<string, mixed> $options From options().
	 */
	public static function ticket( string $type, array $options ): string {
		return Ticket::sign( array( 'type' => $type ) + $options );
	}

	/**
	 * VocalStack settings for a transcription a widget starts.
	 *
	 * @param array<string, mixed> $options The widget's options.
	 * @return array<string, mixed>
	 */
	public static function transcription_settings( array $options ): array {
		$settings = Settings::transcription();
		if ( ! empty( $options['language'] ) ) {
			$settings['spokenLanguage'] = (string) $options['language'];
		}
		if ( ! empty( $options['speakers'] ) ) {
			$settings['speakerLabels'] = (string) $options['speakers'];
		}
		return $settings;
	}
}
