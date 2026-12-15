<?php
/**
 * The admin screens' way to the VocalStack API.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Rest;

use VocalStack\Http\ConnectionException;
use VocalStack\WP\Settings;
use VocalStack\WP\Transcriber\WpHttpClient;
use VocalStack\WP\Widgets\Library;

defined( 'ABSPATH' ) || exit;

/**
 * `/wp-json/vocalstack/v1/api/<path>` forwards to `<api>/v1/<path>` with the
 * site's key, for users with `vocalstack_manage`. Only the method and path
 * pairs in ALLOW pass; everything else is refused before VocalStack is asked.
 * VocalStack's status and error envelope come back unchanged, so the admin
 * shows VocalStack's own messages.
 */
final class Proxy {

	const CAPABILITY = 'vocalstack_manage';

	const ID = '[A-Za-z0-9_-]+';

	/**
	 * Allowed requests: method => path patterns (after /v1/, `{id}` is one id segment).
	 *
	 * Not here on purpose: connect/*, billing writes (checkouts, subscriptions,
	 * payment methods), API keys, and anything that hands out account credentials.
	 */
	const ALLOW = array(
		'GET'    => array(
			'me',
			'billing',
			'billing/usage',
			'languages',
			'tags',
			'metadata-fields',
			'realtime/capabilities',
			// The account's RTMP ingest, for the Live tab's streaming-software source.
			'rtmp',
			'transcriptions',
			'transcriptions/probe',
			'transcriptions/lookup',
			'transcriptions/{id}',
			'transcriptions/{id}/share-links',
			'transcriptions/{id}/transcript',
			'transcriptions/{id}/translation',
			'transcriptions/{id}/summary',
			'transcriptions/{id}/job',
			'transcriptions/{id}/history',
			'transcriptions/{id}/corrections',
			'transcriptions/{id}/voice',
			'transcriptions/{id}/export',
			'transcriptions/{id}/media-token',
			'broadcasts',
			'broadcasts/{id}',
			'broadcasts/{id}/share-links',
			'broadcasts/{id}/audio-sources/{id}/check',
			'speakers',
			'speakers/{id}',
			'support/tickets',
			'support/tickets/{id}',
		),
		'POST'   => array(
			'tags',
			'transcriptions/archive',
			'transcriptions/restore',
			'transcriptions/purge',
			'speakers/{id}/archive',
			'speakers/{id}/restore',
			'support/tickets',
			'support/tickets/{id}/messages',
			'support/tickets/{id}/close',
			'tags/{id}/transcriptions',
			'metadata-fields',
			'corrections/{id}/revert',
			'transcriptions',
			'transcriptions/live',
			'transcriptions/{id}/archive',
			'transcriptions/{id}/restore',
			'transcriptions/{id}/purge',
			'transcriptions/{id}/start',
			'transcriptions/{id}/stop',
			'transcriptions/{id}/pause',
			'transcriptions/{id}/resume',
			'transcriptions/{id}/summarize',
			'transcriptions/{id}/job/retry',
			'transcriptions/{id}/job/start',
			'transcriptions/{id}/corrections',
			'transcriptions/{id}/retranscribe',
			'transcriptions/{id}/publish-token',
			'transcriptions/{id}/voice',
			'transcriptions/{id}/share-links',
			'broadcasts',
			'broadcasts/{id}/archive',
			'broadcasts/{id}/restore',
			'broadcasts/{id}/purge',
			'broadcasts/{id}/record',
			'broadcasts/{id}/audio-sources',
			'broadcasts/{id}/share-links',
		),
		'PATCH'  => array(
			'tags/{id}',
			'speakers/{id}',
			'metadata-fields/{id}',
			'transcriptions/{id}',
			'broadcasts/{id}',
			'share-links/{id}',
		),
		'PUT'    => array(
			'transcriptions/{id}/broadcasts/{id}',
			'transcriptions/{id}/appearances/{id}',
		),
		'DELETE' => array(
			'tags/{id}',
			'speakers/{id}',
			'metadata-fields/{id}',
			'transcriptions/{id}/broadcasts/{id}',
			'broadcasts/{id}/audio-sources/{id}',
			'share-links/{id}',
		),
	);

	/** Request headers passed through to VocalStack. */
	const PASS_HEADERS = array( 'idempotency-key' );

	/**
	 * Hooks.
	 */
	public static function register(): void {
		add_action( 'rest_api_init', array( self::class, 'route' ) );
		add_filter( 'user_has_cap', array( self::class, 'grant_to_administrators' ) );
	}

	/**
	 * Whoever can manage options can manage VocalStack, unless a role editor
	 * set the capability explicitly.
	 *
	 * @param array<string, bool> $allcaps The user's capabilities.
	 * @return array<string, bool>
	 */
	public static function grant_to_administrators( array $allcaps ): array {
		if ( ! isset( $allcaps[ self::CAPABILITY ] ) && ! empty( $allcaps['manage_options'] ) ) {
			$allcaps[ self::CAPABILITY ] = true;
		}
		return $allcaps;
	}

	/**
	 * Register the route.
	 */
	public static function route(): void {
		register_rest_route(
			Routes::NS,
			'/api/(?P<path>[A-Za-z0-9_/-]+)',
			array(
				'methods'             => array( 'GET', 'POST', 'PATCH', 'PUT', 'DELETE' ),
				'callback'            => array( self::class, 'forward' ),
				'permission_callback' => fn() => current_user_can( self::CAPABILITY ),
			)
		);
	}

	/**
	 * Whether a method and path may pass.
	 *
	 * @param string $method HTTP method.
	 * @param string $path   Path after /v1/, without a query.
	 */
	public static function allowed( string $method, string $path ): bool {
		foreach ( self::ALLOW[ $method ] ?? array() as $pattern ) {
			$regex = '#^' . str_replace( array( '/', '\{id\}' ), array( '\/', self::ID ), preg_quote( $pattern, '#' ) ) . '$#';
			if ( preg_match( $regex, $path ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Forward one request.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public static function forward( \WP_REST_Request $request ) {
		$method = $request->get_method();
		$path   = trim( (string) $request['path'], '/' );
		if ( ! self::allowed( $method, $path ) ) {
			return new \WP_Error( 'vocalstack_not_allowed', __( 'This VocalStack request is not available from WordPress.', 'vocalstack' ), array( 'status' => 403 ) );
		}
		$key = Settings::api_key();
		if ( '' === $key ) {
			return new \WP_Error( 'vocalstack_not_connected', __( 'Connect a VocalStack account first.', 'vocalstack' ), array( 'status' => 409 ) );
		}

		$query = $request->get_query_params();
		unset( $query['rest_route'], $query['_wpnonce'], $query['_locale'], $query['_envelope'], $query['_fields'] );
		$url = Settings::api_url() . '/v1/' . $path . ( $query ? '?' . http_build_query( $query ) : '' );

		$headers = array(
			'authorization' => 'Bearer ' . $key,
			'accept'        => 'application/json',
		);
		foreach ( self::PASS_HEADERS as $name ) {
			$value = $request->get_header( $name );
			if ( null !== $value && '' !== $value ) {
				$headers[ $name ] = $value;
			}
		}
		$body = null;
		if ( 'GET' !== $method ) {
			$body = $request->get_body();
			$body = '' === $body ? null : $body;
			// A saved speaker is only renamed here: consent to clone a voice is given in VocalStack.
			if ( 'PATCH' === $method && preg_match( '#^speakers/' . self::ID . '$#', $path ) ) {
				$sent = json_decode( (string) $body, true );
				$body = (string) wp_json_encode( array_intersect_key( is_array( $sent ) ? $sent : array(), array( 'name' => true ) ) );
			}
			$headers['content-type'] = 'application/json';
		}

		try {
			$response = ( new WpHttpClient() )->send( $method, $url, $headers, $body );
		} catch ( ConnectionException $e ) {
			/* translators: %s: the network error. */
			return new \WP_Error( 'vocalstack_unreachable', sprintf( __( 'Could not reach VocalStack: %s', 'vocalstack' ), $e->getMessage() ), array( 'status' => 502 ) );
		}

		$type = (string) $response->header( 'content-type' );
		$data = str_contains( $type, 'json' ) ? json_decode( $response->body, true ) : array(
			'contentType' => $type,
			'body'        => $response->body,
		);
		if ( 'GET' !== $method && $response->status < 400 ) {
			// A tag, a correction, a summary or an archive changes what the public widgets show: they read it fresh.
			Library::flush();
			if ( preg_match( '#^transcriptions/(archive|restore|purge)$#', $path ) ) {
				$sent = json_decode( (string) $body, true );
				foreach ( is_array( $sent['ids'] ?? null ) ? $sent['ids'] : array() as $id ) {
					delete_transient( 'vocalstack_player_' . md5( (string) $id ) );
				}
			} elseif ( preg_match( '#^transcriptions/(' . self::ID . ')#', $path, $m ) ) {
				delete_transient( 'vocalstack_player_' . md5( $m[1] ) );
			}
		}
		// 401 from VocalStack is the site's key, not the admin's session: don't let the browser read it as a logout.
		$status = 401 === $response->status ? 424 : $response->status;
		$out    = new \WP_REST_Response( $data, $status );
		foreach ( array( 'x-request-id', 'retry-after' ) as $name ) {
			if ( null !== $response->header( $name ) ) {
				$out->header( $name, (string) $response->header( $name ) );
			}
		}
		return $out;
	}
}
