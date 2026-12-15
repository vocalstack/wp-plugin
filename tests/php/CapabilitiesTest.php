<?php
/**
 * Settings newer than some VocalStack deployments are sent only once the API
 * lists them.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Capabilities;
use VocalStack\WP\Settings;

final class CapabilitiesTest extends \WP_UnitTestCase {

	private int $asked = 0;

	public function set_up(): void {
		parent::set_up();
		// Ask the (fake) API instead of the suite's default.
		remove_all_filters( 'vocalstack_api_supports_translate' );
		delete_transient( Capabilities::TRANSIENT );
	}

	private function api_lists( array $settings, int $status = 200 ): void {
		add_filter(
			'pre_http_request',
			function ( $pre, $args, $url ) use ( $settings, $status ) {
				if ( ! str_ends_with( (string) wp_parse_url( $url, PHP_URL_PATH ), '/v1/openapi.json' ) ) {
					return $pre;
				}
				++$this->asked;
				$doc = array( 'components' => array( 'schemas' => array( 'Settings' => array( 'properties' => array_fill_keys( $settings, array() ) ) ) ) );
				return array(
					'headers'  => array( 'content-type' => 'application/json' ),
					'body'     => (string) wp_json_encode( $doc ),
					'response' => array( 'code' => $status ),
					'cookies'  => array(),
				);
			},
			10,
			3
		);
	}

	public function test_translate_is_sent_once_the_api_lists_it(): void {
		$this->api_lists( array( 'spokenLanguage', 'translate' ) );
		Settings::update( array( 'translate' => array( 'es' ) ) );
		$this->assertSame( array( 'es' ), Settings::transcription()['translate'] );
		Settings::transcription();
		$this->assertSame( 1, $this->asked, 'The answer is kept.' );
	}

	public function test_an_api_without_translate_gets_none(): void {
		$this->api_lists( array( 'spokenLanguage' ) );
		Settings::update( array( 'translate' => array( 'es' ) ) );
		$this->assertArrayNotHasKey( 'translate', Settings::transcription() );
	}

	public function test_an_api_that_cannot_be_read_gets_none(): void {
		$this->api_lists( array( 'translate' ), 503 );
		$this->assertFalse( Capabilities::translate() );
	}
}
