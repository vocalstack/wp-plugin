<?php
/**
 * The plugin's options and the API key.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Reads and writes settings. The key lives in its own option, never autoloaded
 * and never sent to a browser; `VOCALSTACK_API_KEY` in wp-config.php wins over it.
 */
final class Settings {

	const OPTION     = 'vocalstack_settings';
	const KEY_OPTION = 'vocalstack_api_key';

	const DEFAULT_API_URL       = 'https://api.vocalstack.com';
	const DEFAULT_DASHBOARD_URL = 'https://app.vocalstack.com';

	/** Most languages a transcription is translated into as it is made (VocalStack's cap). */
	const MAX_TRANSLATE = 10;
	/** Minutes with nothing said before a live recording ends, by default. */
	const DEFAULT_MAX_SILENCE = 10;
	/** The longest silence limit VocalStack accepts, in minutes. */
	const MAX_SILENCE_LIMIT = 60;

	/**
	 * Every setting with its default.
	 *
	 * - `language`: a Whisper language code, '' to auto-detect.
	 * - `auto`: transcribe new uploads by themselves: `off`, `audio` or `all` (audio and video).
	 * - `speakers`: VocalStack's `speakerLabels`: `off`, `auto` (label speakers once a
	 *   second one is heard) or `on`.
	 * - `captions`: add the transcript as a captions track to core Video blocks.
	 * - `languages`: the listening languages players offer (translation and,
	 *   where VocalStack has a voice, speech), billed to this account.
	 * - `summary`: ask VocalStack for a title, a summary and its translations with each new transcription.
	 * - `public_tags`: the ids of the tags the search and playlist widgets may show.
	 * - `metadata`: where each of VocalStack's system metadata fields comes from,
	 *   by field key; a source of Metadata::SOURCES, `meta:<key>`,
	 *   `parent_meta:<key>` or `text:<value>`, '' for none.
	 * - `metadata_custom`: `[{ key, source }]`, the workspace's own fields.
	 * - `tag_taxonomies`: taxonomies whose terms (on the file and on the post it
	 *   is attached to) become the transcription's tags.
	 * - `translate`: languages every new transcription is translated into as it
	 *   is transcribed (VocalStack's `settings.translate`, at most 10), so
	 *   readers switch to them at once. Billed to the account.
	 * - `max_silence`: minutes with nothing said after which VocalStack ends a
	 *   live recording this site captures in a browser (microphone or tab: the
	 *   one someone forgets to stop; VocalStack's own default is an hour, billed
	 *   throughout). Pulled streams keep VocalStack's hour, as music or an
	 *   intermission counts as silence.
	 *
	 * @return array{language: string, auto: string, speakers: string, captions: bool, languages: list<string>, summary: bool}
	 */
	public static function defaults(): array {
		return array(
			'language'        => '',
			'auto'            => 'off',
			'speakers'        => 'auto',
			'captions'        => true,
			'languages'       => Languages::DEFAULT_OFFERED,
			'summary'         => true,
			'public_tags'     => array(),
			'metadata'        => Metadata::default_map(),
			'metadata_custom' => array(),
			'tag_taxonomies'  => array(),
			'translate'       => array(),
			'max_silence'     => self::DEFAULT_MAX_SILENCE,
		);
	}

	/**
	 * The settings a new transcription starts with, by VocalStack's names.
	 *
	 * @return array<string, string|bool>
	 */
	public static function transcription(): array {
		$settings = array( 'speakerLabels' => (string) self::get( 'speakers' ) );
		if ( self::get( 'summary' ) ) {
			$settings['summary']             = true;
			$settings['title']               = true;
			$settings['summaryTranslations'] = true;
		}
		$language = (string) self::get( 'language' );
		if ( '' !== $language ) {
			$settings['spokenLanguage'] = $language;
		}
		// Sent only when chosen, and only to an API that knows it (it refuses unknown settings).
		$translate = array_values( array_diff( (array) self::get( 'translate' ), array( $language ) ) );
		if ( $translate && Capabilities::translate() ) {
			$settings['translate'] = $translate;
		}
		return $settings;
	}

	/**
	 * What a live recording this site starts adds to transcription(): when it
	 * ends for silence.
	 *
	 * @return array{maxSilenceS: int}
	 */
	public static function live(): array {
		$minutes = (int) self::get( 'max_silence' );
		return array( 'maxSilenceS' => 60 * max( 1, min( self::MAX_SILENCE_LIMIT, $minutes ) ) );
	}

	/**
	 * The current settings, defaults filled in.
	 *
	 * @return array{language: string, auto: string, speakers: string, captions: bool, languages: list<string>}
	 */
	public static function all(): array {
		$saved = get_option( self::OPTION, array() );
		return array_merge( self::defaults(), is_array( $saved ) ? array_intersect_key( $saved, self::defaults() ) : array() );
	}

	/**
	 * One setting.
	 *
	 * @param string $name A key of defaults().
	 * @return mixed
	 */
	public static function get( string $name ) {
		return self::all()[ $name ] ?? null;
	}

	/**
	 * Save settings, keeping only known keys with valid values.
	 *
	 * @param array<string, mixed> $input New values.
	 */
	public static function update( array $input ): void {
		$next = self::all();
		if ( isset( $input['language'] ) ) {
			$next['language'] = preg_match( '/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/', (string) $input['language'] ) ? (string) $input['language'] : '';
		}
		if ( isset( $input['auto'] ) && in_array( $input['auto'], array( 'off', 'audio', 'all' ), true ) ) {
			$next['auto'] = $input['auto'];
		}
		if ( isset( $input['speakers'] ) && in_array( $input['speakers'], array( 'off', 'auto', 'on' ), true ) ) {
			$next['speakers'] = $input['speakers'];
		}
		if ( isset( $input['captions'] ) ) {
			$next['captions'] = (bool) $input['captions'];
		}
		if ( isset( $input['summary'] ) ) {
			$next['summary'] = (bool) $input['summary'];
		}
		if ( isset( $input['public_tags'] ) && is_array( $input['public_tags'] ) ) {
			$next['public_tags'] = array_values( array_unique( array_filter( array_map( 'strval', $input['public_tags'] ), fn( $id ) => (bool) preg_match( '/^[A-Za-z0-9_-]{1,64}$/', $id ) ) ) );
			Widgets\Library::flush();
		}
		if ( isset( $input['metadata'] ) && is_array( $input['metadata'] ) ) {
			$map = Metadata::default_map();
			foreach ( array_keys( $map ) as $key ) {
				if ( array_key_exists( $key, $input['metadata'] ) ) {
					$map[ $key ] = Metadata::clean_source( (string) $input['metadata'][ $key ] );
				}
			}
			$next['metadata'] = $map;
		}
		if ( isset( $input['metadata_custom'] ) && is_array( $input['metadata_custom'] ) ) {
			$custom = array();
			foreach ( $input['metadata_custom'] as $row ) {
				$key    = is_array( $row ) ? (string) ( $row['key'] ?? '' ) : '';
				$source = is_array( $row ) ? Metadata::clean_source( (string) ( $row['source'] ?? '' ) ) : '';
				if ( Metadata::is_custom_key( $key ) && '' !== $source && ! isset( $custom[ strtolower( $key ) ] ) ) {
					$custom[ strtolower( $key ) ] = array(
						'key'    => $key,
						'source' => $source,
					);
				}
			}
			$next['metadata_custom'] = array_slice( array_values( $custom ), 0, Metadata::MAX_CUSTOM );
		}
		if ( isset( $input['tag_taxonomies'] ) && is_array( $input['tag_taxonomies'] ) ) {
			$next['tag_taxonomies'] = array_values( array_unique( array_filter( array_map( 'strval', $input['tag_taxonomies'] ), fn( $t ) => (bool) preg_match( '/^[a-z0-9_-]{1,32}$/', $t ) ) ) );
		}
		if ( isset( $input['translate'] ) && is_array( $input['translate'] ) ) {
			$next['translate'] = array_slice( array_values( array_unique( array_filter( array_map( 'strval', $input['translate'] ), fn( $c ) => (bool) preg_match( '/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/', $c ) ) ) ), 0, self::MAX_TRANSLATE );
		}
		if ( isset( $input['max_silence'] ) && is_numeric( $input['max_silence'] ) ) {
			$next['max_silence'] = max( 1, min( self::MAX_SILENCE_LIMIT, (int) $input['max_silence'] ) );
		}
		if ( isset( $input['languages'] ) && is_array( $input['languages'] ) ) {
			$next['languages'] = array_values( array_unique( array_filter( array_map( 'strval', $input['languages'] ), fn( $c ) => (bool) preg_match( '/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/', $c ) ) ) );
		}
		update_option( self::OPTION, $next );
	}

	/**
	 * The API key in use, or ''.
	 */
	public static function api_key(): string {
		if ( defined( 'VOCALSTACK_API_KEY' ) && is_string( VOCALSTACK_API_KEY ) && '' !== VOCALSTACK_API_KEY ) {
			return VOCALSTACK_API_KEY;
		}
		return (string) get_option( self::KEY_OPTION, '' );
	}

	/**
	 * Where the key comes from: `constant`, `option` or `none`.
	 */
	public static function key_source(): string {
		if ( defined( 'VOCALSTACK_API_KEY' ) && is_string( VOCALSTACK_API_KEY ) && '' !== VOCALSTACK_API_KEY ) {
			return 'constant';
		}
		return '' === (string) get_option( self::KEY_OPTION, '' ) ? 'none' : 'option';
	}

	/**
	 * Store a key, or forget it with ''.
	 *
	 * @param string $key A `vs_key_…` key.
	 */
	public static function set_api_key( string $key ): void {
		if ( '' === $key ) {
			delete_option( self::KEY_OPTION );
		} else {
			update_option( self::KEY_OPTION, $key, false );
		}
		Plugin::reset_transcriber();
		Balance::forget();
	}

	/**
	 * The API's base URL. `VOCALSTACK_API_URL` points the plugin at another
	 * environment, such as staging.
	 */
	public static function api_url(): string {
		return defined( 'VOCALSTACK_API_URL' ) ? untrailingslashit( (string) VOCALSTACK_API_URL ) : self::DEFAULT_API_URL;
	}

	/**
	 * The dashboard's base URL, for links and one-click connect.
	 */
	public static function dashboard_url(): string {
		return defined( 'VOCALSTACK_DASHBOARD_URL' ) ? untrailingslashit( (string) VOCALSTACK_DASHBOARD_URL ) : self::DEFAULT_DASHBOARD_URL;
	}
}
