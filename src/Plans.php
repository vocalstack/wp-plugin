<?php
/**
 * The plan the connected account could move up to, and what it allows next
 * to the account's own: for the comparison on the VocalStack page.
 *
 * Every name and number comes from VocalStack (`GET /v1/billing/plans` and
 * `GET /v1/billing`): change a plan there and the page follows.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

use VocalStack\WP\Transcriber\TranscriberError;

defined( 'ABSPATH' ) || exit;

/**
 * Plan list and upgrade offer.
 */
final class Plans {

	const CACHE = 'vocalstack_plans';

	/** The limits the comparison shows. */
	const LIMITS = array(
		'concurrentTranscriptions',
		'createsPerHour',
		'createsPerHourUnpaid',
		'maxFileBytes',
		'maxTranscriptionSeconds',
		'retentionAudioDays',
		'retentionVideoDays',
		'vectorSearchesPerHour',
		'questionsPerDay',
	);

	/**
	 * The plans anyone can choose, cached half a day (an hour after a failure).
	 *
	 * @return array<int, array<string, mixed>>
	 */
	public static function all(): array {
		$cached = get_transient( self::CACHE );
		if ( is_array( $cached ) ) {
			return $cached;
		}
		try {
			$list  = Plugin::transcriber()->plans();
			$plans = array_values( array_filter( (array) ( $list['plans'] ?? array() ), 'is_array' ) );
			set_transient( self::CACHE, $plans, 12 * HOUR_IN_SECONDS );
			return $plans;
		} catch ( TranscriberError $e ) {
			set_transient( self::CACHE, array(), HOUR_IN_SECONDS );
			return array();
		}
	}

	/**
	 * The account's plan and the next one up that can be bought from the
	 * dashboard (not one billed by arrangement), or null when there is none.
	 *
	 * @return array<string, mixed>|null `current`, `upgrade` and `url`.
	 */
	public static function offer(): ?array {
		$balance = Balance::get();
		if ( is_wp_error( $balance ) || ! ( $balance['enabled'] ?? true ) || '' === (string) ( $balance['planId'] ?? '' ) ) {
			return null;
		}
		$plans   = self::all();
		$current = null;
		foreach ( $plans as $plan ) {
			if ( (string) ( $plan['id'] ?? '' ) === $balance['planId'] ) {
				$current = $plan;
			}
		}
		if ( null === $current ) {
			return null;
		}
		$price   = (float) ( $current['priceMonth'] ?? 0 );
		$choices = array_filter(
			$plans,
			fn( array $p ) => empty( $p['billedExternally'] ) && 'custom' !== ( $p['kind'] ?? '' ) && (float) ( $p['priceMonth'] ?? 0 ) > $price
		);
		if ( ! $choices ) {
			return null;
		}
		usort( $choices, fn( array $a, array $b ) => (float) $a['priceMonth'] <=> (float) $b['priceMonth'] );
		$upgrade = reset( $choices );
		return array(
			// Whether the account has ever paid: until then `createsPerHourUnpaid` is its hourly limit.
			'hasPaid' => (bool) ( $balance['hasPaid'] ?? true ),
			'current' => self::slim( $current ),
			'upgrade' => self::slim( $upgrade ),
			'url'     => Settings::dashboard_url() . '/billing?open=' . rawurlencode( (string) $upgrade['id'] ),
		);
	}

	/**
	 * What the comparison needs of a plan.
	 *
	 * @param array<string, mixed> $plan A PlanListing.
	 * @return array<string, mixed>
	 */
	private static function slim( array $plan ): array {
		$limits = is_array( $plan['limits'] ?? null ) ? $plan['limits'] : array();
		$out    = array();
		foreach ( self::LIMITS as $key ) {
			$value       = $limits[ $key ] ?? null;
			$out[ $key ] = is_numeric( $value ) ? (int) $value : null;
		}
		return array(
			'id'             => (string) ( $plan['id'] ?? '' ),
			'name'           => (string) ( $plan['name'] ?? '' ),
			'priceMonth'     => (float) ( $plan['priceMonth'] ?? 0 ),
			'monthlyCredit'  => (float) ( $plan['monthlyCredit'] ?? 0 ),
			'warmStart'      => (string) ( $plan['warmStart'] ?? '' ),
			'minimumSeconds' => (int) ( $plan['rates']['minimumSeconds'] ?? 0 ),
			'limits'         => $out,
		);
	}
}
