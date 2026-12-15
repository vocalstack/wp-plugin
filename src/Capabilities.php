<?php
/**
 * What the VocalStack API this site talks to accepts, for settings newer than
 * some deployments of it.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

defined( 'ABSPATH' ) || exit;

/**
 * VocalStack refuses a setting it does not know (422), so a setting added in
 * a later API version is sent only once the API's own description lists it.
 * The answer is kept for 12 hours (an hour when it could not be read).
 */
final class Capabilities {

	const TRANSIENT = 'vocalstack_api_settings';

	/**
	 * Whether `settings.translate` (VocalStack contract 2.7) is accepted.
	 */
	public static function translate(): bool {
		/**
		 * Filters whether the VocalStack API accepts `settings.translate`.
		 *
		 * @param bool|null $supported null to ask the API.
		 */
		$forced = apply_filters( 'vocalstack_api_supports_translate', null );
		if ( null !== $forced ) {
			return (bool) $forced;
		}
		return in_array( 'translate', self::settings(), true );
	}

	/**
	 * The names of the settings VocalStack's API description lists.
	 *
	 * @return list<string>
	 */
	private static function settings(): array {
		$known = get_transient( self::TRANSIENT );
		if ( is_array( $known ) ) {
			return $known;
		}
		$names    = array();
		$response = wp_remote_get( Settings::api_url() . '/v1/openapi.json', array( 'timeout' => 5 ) );
		if ( ! is_wp_error( $response ) && 200 === wp_remote_retrieve_response_code( $response ) ) {
			$doc   = json_decode( wp_remote_retrieve_body( $response ), true );
			$props = $doc['components']['schemas']['Settings']['properties'] ?? null;
			if ( is_array( $props ) ) {
				$names = array_values( array_map( 'strval', array_keys( $props ) ) );
			}
		}
		set_transient( self::TRANSIENT, $names, $names ? 12 * HOUR_IN_SECONDS : HOUR_IN_SECONDS );
		return $names;
	}
}
