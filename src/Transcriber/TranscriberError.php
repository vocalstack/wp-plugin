<?php
/**
 * A failed VocalStack call.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Transcriber;

defined( 'ABSPATH' ) || exit;

/**
 * Carries VocalStack's HTTP status (0 when it was not reached) and error code.
 */
class TranscriberError extends \RuntimeException {

	/**
	 * Build the error.
	 *
	 * @param string $message     What went wrong, for the editor.
	 * @param string $error_code  VocalStack's code, such as `unauthorized`.
	 * @param int    $http_status The HTTP status, or 0.
	 * @param array  $details     VocalStack's `data.details`, such as a plan
	 *                            limit's `upgrade` offer.
	 */
	public function __construct(
		string $message,
		public readonly string $error_code = 'http_error',
		public readonly int $http_status = 0,
		public readonly array $details = array(),
	) {
		parent::__construct( $message );
	}

	/**
	 * What of `details` a WordPress error may carry to the current user's
	 * browser: the plan VocalStack offered (for those who manage VocalStack,
	 * who are the ones who can act on it) and when to try again.
	 *
	 * @param array<string, mixed> $details VocalStack's `data.details`.
	 * @return array<string, mixed>
	 */
	public static function visible( array $details ): array {
		$out = array();
		if ( isset( $details['retryAfterS'] ) && is_numeric( $details['retryAfterS'] ) ) {
			$out['retryAfterS'] = (float) $details['retryAfterS'];
		}
		$upgrade = $details['upgrade'] ?? null;
		if ( is_array( $upgrade ) && is_string( $upgrade['url'] ?? null ) && str_starts_with( $upgrade['url'], 'https://' ) && current_user_can( \VocalStack\WP\Rest\Proxy::CAPABILITY ) ) {
			$out['upgrade']  = array_intersect_key( $upgrade, array_flip( array( 'plan', 'name', 'limit', 'monthlyCredit', 'url' ) ) );
			$out['metric']   = is_string( $details['metric'] ?? null ) ? $details['metric'] : '';
			$out['planName'] = is_string( $details['planName'] ?? null ) ? $details['planName'] : '';
		}
		return $out;
	}
}
