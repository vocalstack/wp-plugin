<?php
/**
 * The site details attached to support requests and shown in Site Health.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Diagnostics;
use VocalStack\WP\Media;
use VocalStack\WP\Settings;

/**
 * Diagnostics.
 */
final class DiagnosticsTest extends TestCase {

	/**
	 * The report never carries the key, and stays short enough to attach.
	 */
	public function test_the_text_never_holds_the_key(): void {
		$key = 'vs_key_' . str_repeat( 'a', 40 );
		Settings::set_api_key( $key );
		$text = Diagnostics::text();
		$this->assertStringNotContainsString( $key, $text );
		$this->assertStringNotContainsString( substr( $key, -8 ), $text );
		$this->assertStringContainsString( VOCALSTACK_VERSION, $text );
		$this->assertLessThanOrEqual( Diagnostics::MAX_TEXT, mb_strlen( $text ) );
	}

	/**
	 * Files are counted by state, and failures say why.
	 */
	public function test_files_by_state_and_recent_failures(): void {
		$done   = $this->audio();
		$failed = $this->audio();
		$this->audio();
		update_post_meta( $done, Media::STATE, 'done' );
		update_post_meta( $failed, Media::STATE, 'failed' );
		update_post_meta(
			$failed,
			Media::JOB,
			array(
				'errorCode' => 'unsupported_media',
				'error'     => 'The file has no audio.',
			)
		);
		$sections = Diagnostics::sections( false );
		$this->assertSame( '3', $sections['Files']['Audio and video'] );
		$this->assertSame( '1', $sections['Files']['Done'] );
		$this->assertSame( '1', $sections['Files']['None'] );
		$this->assertSame( 'unsupported_media: The file has no audio.', $sections['Recent failures'][ 'File #' . $failed ] );
		$this->assertArrayNotHasKey( 'Site', $sections );
	}

	/**
	 * Site Health gets a VocalStack section.
	 */
	public function test_site_health_section(): void {
		$info = apply_filters( 'debug_information', array() );
		$this->assertSame( 'VocalStack', $info['vocalstack']['label'] );
		$this->assertArrayHasKey( 'plugin_version', $info['vocalstack']['fields'] );
	}

	/**
	 * Only people who may see the VocalStack page can read it.
	 */
	public function test_the_route_needs_the_page_capability(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'subscriber' ) ) );
		$this->assertSame( 403, rest_do_request( new \WP_REST_Request( 'GET', '/vocalstack/v1/diagnostics' ) )->get_status() );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		$response = rest_do_request( new \WP_REST_Request( 'GET', '/vocalstack/v1/diagnostics' ) );
		$this->assertSame( 200, $response->get_status() );
		$this->assertStringContainsString( 'Site details', $response->get_data()['text'] );
	}
}
