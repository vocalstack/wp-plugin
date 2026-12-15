<?php
/**
 * The upgrade offer on the VocalStack page.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Balance;
use VocalStack\WP\Plans;
use VocalStack\WP\Transcriber\TranscriberError;

/**
 * Plans.
 */
final class PlansTest extends TestCase {

	public function set_up(): void {
		parent::set_up();
		delete_transient( Plans::CACHE );
		Balance::forget();
	}

	public function test_the_offer_is_the_next_plan_up_with_vocalstack_numbers(): void {
		$offer = Plans::offer();
		$this->assertSame( 'payg', $offer['current']['id'] );
		$this->assertSame( 'premium', $offer['upgrade']['id'], 'the cheapest plan above, not the one billed by arrangement' );
		// Exactly what the API said: the plugin keeps no numbers of its own.
		$this->assertSame( $this->vs->plans['plans'][0]['limits']['concurrentTranscriptions'], $offer['current']['limits']['concurrentTranscriptions'] );
		$this->assertSame( $this->vs->plans['plans'][1]['limits']['concurrentTranscriptions'], $offer['upgrade']['limits']['concurrentTranscriptions'] );
		$this->assertSame( $this->vs->plans['plans'][1]['limits']['createsPerHour'], $offer['upgrade']['limits']['createsPerHour'] );
		$this->assertNull( $offer['upgrade']['limits']['retentionAudioDays'], 'null is no limit' );
		$this->assertSame( 'warm_offpeak', $offer['upgrade']['warmStart'] );
		$this->assertSame( 0, $offer['upgrade']['minimumSeconds'] );
		$this->assertStringEndsWith( '/billing?open=premium', $offer['url'] );
	}

	public function test_an_account_that_never_paid_gets_its_lower_hourly_limit(): void {
		$this->vs->billing['hasPaid'] = false;
		$offer                        = Plans::offer();
		$this->assertFalse( $offer['hasPaid'] );
		$this->assertSame( $this->vs->plans['plans'][0]['limits']['createsPerHourUnpaid'], $offer['current']['limits']['createsPerHourUnpaid'] );
		Balance::forget();
		$this->vs->billing['hasPaid'] = true;
		$this->assertTrue( Plans::offer()['hasPaid'] );
	}

	public function test_no_offer_on_the_top_self_serve_plan(): void {
		$this->vs->billing['plan'] = array(
			'id'   => 'premium',
			'name' => 'Premium',
			'kind' => 'subscription',
		);
		$this->assertNull( Plans::offer() );
	}

	public function test_no_offer_when_billing_is_off_or_unreadable(): void {
		$this->vs->billing['enabled'] = false;
		$this->assertNull( Plans::offer() );
		Balance::forget();
		$this->vs->billing['enabled'] = true;
		$this->vs->billing['plan']    = array(
			'id'   => 'unknown',
			'name' => 'Old plan',
			'kind' => 'x',
		);
		$this->assertNull( Plans::offer(), 'a plan the list does not have' );
	}

	public function test_the_list_is_cached_and_a_failure_is_not_retried_at_once(): void {
		Plans::all();
		Plans::all();
		$this->assertCount( 1, array_filter( $this->vs->calls, fn( $c ) => 'plans' === $c[0] ) );
		delete_transient( Plans::CACHE );
		$this->vs->fail = new TranscriberError( 'down', 'server_error', 503 );
		$this->assertSame( array(), Plans::all() );
		$this->vs->fail = null;
		$this->assertSame( array(), Plans::all(), 'waits before asking again' );
	}

	public function test_the_route_is_for_vocalstack_managers(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$this->assertSame( 403, rest_do_request( new \WP_REST_Request( 'GET', '/vocalstack/v1/plans/offer' ) )->get_status() );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		$response = rest_do_request( new \WP_REST_Request( 'GET', '/vocalstack/v1/plans/offer' ) );
		$this->assertSame( 200, $response->get_status() );
		$this->assertSame( 'premium', $response->get_data()['upgrade']['id'] );
	}
}
