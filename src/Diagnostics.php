<?php
/**
 * What support needs to know about this site: the plugin, its connection and
 * settings, its files' states and recent failures, and WordPress itself.
 * Shown in Tools → Site Health → Info, and attached to a support request when
 * the person writing it leaves that box ticked. Never the API key.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Builds the report.
 */
final class Diagnostics {

	/** Failures listed, newest first. */
	const FAILURES = 5;

	/** The attached text stays this short, so the message has room (VocalStack takes 4,000 characters). */
	const MAX_TEXT = 1800;

	/**
	 * Hooks.
	 */
	public static function register(): void {
		add_filter( 'debug_information', array( self::class, 'site_health' ) );
	}

	/**
	 * The report, as titled sections of label => value.
	 *
	 * @param bool $environment Include WordPress, PHP, theme and plugins (Site Health has its own).
	 * @return array<string, array<string, string>>
	 */
	public static function sections( bool $environment = true ): array {
		$latest   = Updates::latest();
		$sections = array(
			'Plugin'   => array(
				'Version'      => VOCALSTACK_VERSION . ( $latest ? ' (' . $latest . ' available)' : '' ),
				'Auto-updates' => Updates::auto_updates_on() ? 'on' : 'off',
				'Key'          => Settings::key_source(),
			),
			'Account'  => self::account(),
			'Settings' => self::settings(),
			'Files'    => self::files(),
		);
		$failures = self::failures();
		if ( $failures ) {
			$sections['Recent failures'] = $failures;
		}
		if ( $environment ) {
			$sections['Site'] = self::environment();
		}
		return $sections;
	}

	/**
	 * The report as plain text, at most MAX_TEXT characters.
	 */
	public static function text(): string {
		$lines = array( '--- Site details (VocalStack for WordPress) ---' );
		foreach ( self::sections() as $title => $fields ) {
			$lines[] = $title . ':';
			foreach ( $fields as $label => $value ) {
				$lines[] = '  ' . $label . ': ' . $value;
			}
		}
		$text = implode( "\n", $lines );
		return mb_strlen( $text ) > self::MAX_TEXT ? mb_substr( $text, 0, self::MAX_TEXT - 1 ) . '…' : $text;
	}

	/**
	 * A VocalStack section in Tools → Site Health → Info.
	 *
	 * @param array<string, mixed> $info The sections so far.
	 * @return array<string, mixed>
	 */
	public static function site_health( $info ) {
		if ( ! is_array( $info ) ) {
			return $info;
		}
		$fields = array();
		foreach ( self::sections( false ) as $title => $values ) {
			foreach ( $values as $label => $value ) {
				$fields[ sanitize_key( $title . '_' . $label ) ] = array(
					'label' => $title . ': ' . $label,
					'value' => $value,
				);
			}
		}
		$info['vocalstack'] = array(
			'label'  => 'VocalStack',
			'fields' => $fields,
		);
		return $info;
	}

	/**
	 * The connected workspace and plan, from the cached balance when there is one.
	 *
	 * @return array<string, string>
	 */
	private static function account(): array {
		if ( '' === Settings::api_key() ) {
			return array( 'Connected' => 'no' );
		}
		$workspace = Workspace::current();
		$out       = array(
			'Connected' => 'yes',
			'Workspace' => $workspace ? trim( $workspace['name'] . ' (' . $workspace['id'] . ')' ) : 'unknown',
		);
		$balance   = Balance::get();
		if ( is_wp_error( $balance ) ) {
			$out['Balance'] = 'error: ' . $balance->get_error_code();
			return $out;
		}
		$out['Plan']      = '' !== $balance['planId'] ? $balance['planId'] : 'unknown';
		$out['Can start'] = $balance['canStart'] ? 'yes' : 'no' . ( $balance['startBlock'] ? ' (' . $balance['startBlock'] . ')' : '' );
		if ( $balance['enabled'] ) {
			$out['Credit'] = number_format( (float) $balance['balance'], 2, '.', '' );
		}
		if ( Settings::DEFAULT_API_URL !== Settings::api_url() ) {
			$out['API'] = Settings::api_url();
		}
		return $out;
	}

	/**
	 * The plugin's settings that change what it does.
	 *
	 * @return array<string, string>
	 */
	private static function settings(): array {
		$all = Settings::all();
		return array(
			'Spoken language'  => '' !== $all['language'] ? (string) $all['language'] : 'auto',
			'Auto-transcribe'  => (string) $all['auto'],
			'Speaker labels'   => (string) $all['speakers'],
			'Captions'         => $all['captions'] ? 'on' : 'off',
			'Summary'          => $all['summary'] ? 'on' : 'off',
			'Translate'        => $all['translate'] ? implode( ', ', (array) $all['translate'] ) : 'none',
			'Live silence end' => (int) $all['max_silence'] . ' min',
		);
	}

	/**
	 * How many audio and video files are in each state.
	 *
	 * @return array<string, string>
	 */
	private static function files(): array {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- a one-off count for a support report.
		$rows   = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT COALESCE(m.meta_value, 'none') AS state, COUNT(*) AS n FROM {$wpdb->posts} p
				LEFT JOIN {$wpdb->postmeta} m ON m.post_id = p.ID AND m.meta_key = %s
				WHERE p.post_type = 'attachment' AND (p.post_mime_type LIKE %s OR p.post_mime_type LIKE %s)
				GROUP BY state",
				Media::STATE,
				$wpdb->esc_like( 'audio/' ) . '%',
				$wpdb->esc_like( 'video/' ) . '%'
			)
		);
		$counts = array();
		foreach ( (array) $rows as $row ) {
			$counts[ (string) $row->state ] = (int) $row->n;
		}
		if ( ! $counts ) {
			return array( 'Audio and video' => '0' );
		}
		ksort( $counts );
		$out = array( 'Audio and video' => (string) array_sum( $counts ) );
		foreach ( $counts as $state => $n ) {
			$out[ ucfirst( $state ) ] = (string) $n;
		}
		$next = wp_next_scheduled( Jobs::POLL_HOOK );
		if ( $next ) {
			$out['Next check'] = human_time_diff( time(), $next ) . ( $next < time() ? ' overdue' : '' );
		}
		return $out;
	}

	/**
	 * The newest failed files: id, code and message.
	 *
	 * @return array<string, string>
	 */
	private static function failures(): array {
		$ids = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'any',
				'posts_per_page' => self::FAILURES,
				'fields'         => 'ids',
				'orderby'        => 'modified',
				'meta_key'       => Media::STATE, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'     => 'failed', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			)
		);
		$out = array();
		foreach ( $ids as $id ) {
			$job                   = get_post_meta( $id, Media::JOB, true );
			$job                   = is_array( $job ) ? $job : array();
			$code                  = (string) ( $job['errorCode'] ?? 'failed' );
			$message               = mb_substr( (string) ( $job['error'] ?? '' ), 0, 120 );
			$out[ 'File #' . $id ] = trim( $code . ': ' . $message, ': ' );
		}
		return $out;
	}

	/**
	 * WordPress, PHP, the theme and the other active plugins.
	 *
	 * @return array<string, string>
	 */
	private static function environment(): array {
		global $wp_version;
		$theme   = wp_get_theme();
		$plugins = array();
		if ( ! function_exists( 'get_plugins' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		$all = get_plugins();
		foreach ( (array) get_option( 'active_plugins', array() ) as $file ) {
			if ( Updates::basename() !== $file && isset( $all[ $file ] ) ) {
				$plugins[] = $all[ $file ]['Name'] . ' ' . $all[ $file ]['Version'];
			}
		}
		return array(
			'WordPress'     => $wp_version . ( is_multisite() ? ' (multisite)' : '' ),
			'PHP'           => PHP_VERSION,
			'Language'      => get_locale(),
			'Memory limit'  => (string) ini_get( 'memory_limit' ),
			'Max upload'    => size_format( wp_max_upload_size() ),
			'WP-Cron'       => defined( 'DISABLE_WP_CRON' ) && DISABLE_WP_CRON ? 'disabled' : 'on',
			'Can update'    => wp_is_file_mod_allowed( 'capability_update_core' ) ? 'yes' : 'no',
			'Theme'         => $theme->get( 'Name' ) . ' ' . $theme->get( 'Version' ),
			'Other plugins' => $plugins ? implode( ', ', $plugins ) : 'none',
		);
	}
}
