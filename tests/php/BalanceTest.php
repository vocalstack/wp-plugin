<?php
/**
 * Remaining minutes from the billing view.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Balance;
use VocalStack\WP\Settings;
use VocalStack\WP\Transcriber\TranscriberError;

final class BalanceTest extends TestCase {

	public function test_minutes_are_the_balance_at_each_rate(): void {
		$summary = Balance::summarize( $this->vs->billing );
		// $10 at $0.50/h is 20 h; at $1.50/h it is 6 h 40 min.
		$this->assertSame( 1200, $summary['fileMinutes'] );
		$this->assertSame( 400, $summary['liveMinutes'] );
		$this->assertSame( 5, $summary['minimumMinutes'] );
		$this->assertSame( 'Pay as you go', $summary['plan'] );
	}

	public function test_the_plan_and_how_many_it_runs_at_once(): void {
		// Whatever VocalStack says, passed on as it is: none of these numbers is in the plugin.
		$limit   = 7;
		$running = 3;
		$billing = $this->vs->billing;

		$billing['limitsUsage'] = array(
			'concurrentLimit' => $limit,
			'running'         => $running,
			'createdLastHour' => $running,
		);
		$summary                = Balance::summarize( $billing );
		$this->assertSame( 'payg', $summary['planId'] );
		$this->assertSame( $limit, $summary['concurrentLimit'] );
		$this->assertSame( $running, $summary['running'] );

		// Without usage, the plan's limit; without either, no limit.
		unset( $billing['limitsUsage'] );
		$billing['limits'] = array( 'concurrentTranscriptions' => $limit );
		$this->assertSame( $limit, Balance::summarize( $billing )['concurrentLimit'] );
		$this->assertSame( 0, Balance::summarize( $billing )['running'] );
		$billing['limits'] = null;
		$billing['plan']   = null;
		$this->assertNull( Balance::summarize( $billing )['concurrentLimit'] );
		$this->assertSame( '', Balance::summarize( $billing )['planId'] );
	}

	public function test_auto_top_up_is_offered_only_when_a_card_allows_it_and_it_is_off(): void {
		$billing = $this->vs->billing;
		$off     = static function ( ?bool $available, bool $enabled = false ) use ( $billing ) {
			$billing['autoTopUp'] = null === $available ? null : compact( 'available', 'enabled' );
			return Balance::summarize( $billing )['autoTopUpOff'];
		};
		$this->assertTrue( $off( true ) );
		$this->assertFalse( $off( true, true ) );
		$this->assertFalse( $off( false ) );
		$this->assertFalse( $off( null ) );
		$this->assertStringEndsWith( '/billing/payment', Balance::summarize( $billing )['autoTopUpUrl'] );
	}

	public function test_a_negative_balance_leaves_no_minutes(): void {
		$billing            = $this->vs->billing;
		$billing['balance'] = -2.5;
		$this->assertSame( 0, Balance::summarize( $billing )['fileMinutes'] );
	}

	public function test_an_unbilled_server_is_unlimited(): void {
		$summary = Balance::summarize(
			array(
				'enabled' => false,
				'balance' => 0,
				'rates'   => null,
			)
		);
		$this->assertNull( $summary['fileMinutes'] );
		$this->assertNull( $summary['liveMinutes'] );
	}

	public function test_the_answer_is_cached_until_asked_fresh(): void {
		Balance::get();
		Balance::get();
		$this->assertSame( array( 'billing' ), $this->vs->names() );
		Balance::get( true );
		$this->assertSame( array( 'billing', 'billing' ), $this->vs->names() );
	}

	public function test_changing_the_key_forgets_the_cache(): void {
		Balance::get();
		Settings::set_api_key( 'vs_key_other' );
		Balance::get();
		$this->assertSame( array( 'billing', 'billing' ), $this->vs->names() );
	}

	public function test_a_key_without_billing_access_says_so(): void {
		$this->vs->fail = new TranscriberError( 'forbidden', 'forbidden', 403 );
		$result         = Balance::get();
		$this->assertWPError( $result );
		$this->assertStringContainsString( 'not allowed', $result->get_error_message() );
	}

	public function test_a_refused_key_is_marked_so_the_page_offers_to_reconnect(): void {
		$this->vs->fail = new TranscriberError( 'this API key was revoked', 'invalid_token', 401 );
		$result         = Balance::get();
		$this->assertWPError( $result );
		$this->assertTrue( $result->get_error_data()['rejected'] );

		$this->vs->fail = new TranscriberError( 'forbidden', 'forbidden', 403 );
		$this->assertFalse( Balance::get()->get_error_data()['rejected'] );
	}

	public function test_only_administrators_see_the_balance(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$response = rest_get_server()->dispatch( new \WP_REST_Request( 'GET', '/vocalstack/v1/balance' ) );
		$this->assertSame( 403, $response->get_status() );

		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		$response = rest_get_server()->dispatch( new \WP_REST_Request( 'GET', '/vocalstack/v1/balance' ) );
		$this->assertSame( 200, $response->get_status() );
		$this->assertSame( 1200, $response->get_data()['fileMinutes'] );
	}
}
