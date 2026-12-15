<?php
/**
 * Tells administrators when a newer VocalStack plugin is out, and how much it
 * matters: a patch is mentioned, a minor version is a warning, and a major
 * version turns the plugin off until it is updated (an older plugin may no
 * longer work with VocalStack).
 *
 * The newer version comes from WordPress's own update check against
 * WordPress.org (the `update_plugins` transient): the plugin asks no other
 * server.
 *
 * Automatic updates stay the site's choice, as WordPress.org asks of plugins:
 * the plugin offers a one-click way to turn them on, and never turns them on
 * by itself.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

use VocalStack\WP\Rest\Proxy;

defined( 'ABSPATH' ) || exit;

/**
 * Update notices, the major-version lock, and the automatic updates offer.
 */
final class Updates {

	/** User meta: the version whose notice the user dismissed. */
	const DISMISSED = 'vocalstack_update_dismissed';

	/** User meta: the user said no to automatic updates. */
	const AUTO_DECLINED = 'vocalstack_auto_update_declined';

	/**
	 * Hooks. Called in every mode, the locked one too.
	 */
	public static function register(): void {
		add_action( 'admin_notices', array( self::class, 'notice' ) );
		add_action( 'network_admin_notices', array( self::class, 'notice' ) );
		add_action( 'admin_init', array( self::class, 'handle' ) );
		// After an update the lock is lifted on the next page, without waiting for the next check.
		add_action( 'upgrader_process_complete', array( self::class, 'after_upgrade' ), 10, 2 );
	}

	/**
	 * The plugin's basename, as WordPress names it in update data.
	 */
	public static function basename(): string {
		return plugin_basename( VOCALSTACK_FILE );
	}

	/**
	 * The newest version WordPress.org has, when it is newer than this one.
	 */
	public static function latest(): ?string {
		$entry   = self::entry();
		$version = $entry ? (string) ( $entry->new_version ?? '' ) : '';
		return '' !== $version && version_compare( $version, VOCALSTACK_VERSION, '>' ) ? $version : null;
	}

	/**
	 * WordPress's update data for this plugin, or null.
	 */
	private static function entry(): ?object {
		$updates = get_site_transient( 'update_plugins' );
		$entry   = is_object( $updates ) && isset( $updates->response[ self::basename() ] ) ? $updates->response[ self::basename() ] : null;
		return is_object( $entry ) ? $entry : null;
	}

	/**
	 * Why this site can't install the newer version, or '' when it can: the
	 * PHP or WordPress it needs, or file changes turned off here (a site
	 * deployed by its host or from git). Such a site is warned, never locked:
	 * locking it would leave it off with no way to update.
	 */
	public static function blocked_by(): string {
		$entry = self::entry();
		if ( ! $entry ) {
			return '';
		}
		$php = (string) ( $entry->requires_php ?? '' );
		if ( '' !== $php && ! is_php_version_compatible( $php ) ) {
			return 'php';
		}
		$wp = (string) ( $entry->requires ?? '' );
		if ( '' !== $wp && ! is_wp_version_compatible( $wp ) ) {
			return 'WordPress';
		}
		if ( ! wp_is_file_mod_allowed( 'capability_update_core' ) ) {
			return 'file_mods';
		}
		return '';
	}

	/**
	 * What blocked_by() means, in words. Separate so the plugin's start-up
	 * check loads no translations (WordPress warns when that happens early).
	 *
	 * @param string $code From blocked_by().
	 */
	private static function blocked_text( string $code ): string {
		$entry = self::entry();
		switch ( $code ) {
			case 'php':
				/* translators: %s: PHP version */
				return sprintf( __( 'It needs PHP %s or later, and this site runs an older PHP: ask your host to update PHP first.', 'vocalstack' ), (string) ( $entry->requires_php ?? '' ) );
			case 'WordPress':
				/* translators: %s: WordPress version */
				return sprintf( __( 'It needs WordPress %s or later: update WordPress first.', 'vocalstack' ), (string) ( $entry->requires ?? '' ) );
			case 'file_mods':
				return __( 'Plugins can’t be updated from this dashboard: whoever deploys this site needs to install it.', 'vocalstack' );
		}
		return '';
	}

	/**
	 * How far behind `$current` is: none, patch, minor or major.
	 *
	 * @param string      $current The installed version.
	 * @param string|null $latest  The newest, or null when there is none.
	 */
	public static function level( string $current, ?string $latest ): string {
		if ( null === $latest || ! version_compare( $latest, $current, '>' ) ) {
			return 'none';
		}
		$part                      = static function ( string $version ): array {
			$numbers = array_map( 'intval', explode( '.', preg_replace( '/[^0-9.].*$/', '', $version ) ) );
			return array_pad( $numbers, 3, 0 );
		};
		list( $a_major, $a_minor ) = $part( $current );
		list( $b_major, $b_minor ) = $part( $latest );
		if ( $b_major > $a_major ) {
			return 'major';
		}
		if ( $b_major === $a_major && $b_minor > $a_minor ) {
			return 'minor';
		}
		return 'patch';
	}

	/**
	 * Whether a major version is out, so the plugin is off until updated.
	 */
	public static function locked(): bool {
		// Only when this site can install it: otherwise a warning, not a dead plugin.
		$locked = 'major' === self::level( VOCALSTACK_VERSION, self::latest() ) && '' === self::blocked_by();
		/**
		 * Filters whether the plugin is off until it is updated to the newer
		 * major version.
		 *
		 * @param bool $locked Whether a newer major version is out.
		 */
		return (bool) apply_filters( 'vocalstack_update_required', $locked );
	}

	/**
	 * Whether WordPress updates this plugin automatically.
	 */
	public static function auto_updates_on(): bool {
		if ( ! function_exists( 'wp_is_auto_update_enabled_for_type' ) || ! wp_is_auto_update_enabled_for_type( 'plugin' ) ) {
			return false;
		}
		return in_array( self::basename(), (array) get_site_option( 'auto_update_plugins', array() ), true );
	}

	/**
	 * Whether this user may turn on automatic updates here: WordPress allows
	 * them, and the user can update plugins.
	 */
	public static function can_turn_on_auto_updates(): bool {
		return function_exists( 'wp_is_auto_update_enabled_for_type' )
			&& wp_is_auto_update_enabled_for_type( 'plugin' )
			&& current_user_can( 'update_plugins' )
			&& ( ! is_multisite() || is_network_admin() || current_user_can( 'manage_network_plugins' ) );
	}

	/**
	 * Where to update: WordPress's own one-click update for this plugin.
	 */
	public static function update_url(): string {
		return wp_nonce_url( self_admin_url( 'update.php?action=upgrade-plugin&plugin=' . rawurlencode( self::basename() ) ), 'upgrade-plugin_' . self::basename() );
	}

	/**
	 * An action link for this page, signed.
	 *
	 * @param string $action dismiss, auto_on or auto_no.
	 * @param string $value  The version, for dismiss.
	 */
	private static function action_url( string $action, string $value = '' ): string {
		return wp_nonce_url(
			add_query_arg(
				array(
					'vocalstack_update' => $action,
					'v'                 => $value,
				)
			),
			'vocalstack_update_' . $action
		);
	}

	/**
	 * The links in the notices: dismiss a version, and turn automatic updates on or say no.
	 */
	public static function handle(): void {
		$action = isset( $_GET['vocalstack_update'] ) ? sanitize_key( wp_unslash( $_GET['vocalstack_update'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Checked below, per action.
		if ( '' === $action ) {
			return;
		}
		check_admin_referer( 'vocalstack_update_' . $action );
		if ( 'dismiss' === $action ) {
			$version = isset( $_GET['v'] ) ? sanitize_text_field( wp_unslash( $_GET['v'] ) ) : '';
			update_user_meta( get_current_user_id(), self::DISMISSED, $version );
		} elseif ( 'auto_on' === $action ) {
			self::turn_on_auto_updates();
		} elseif ( 'auto_no' === $action ) {
			update_user_meta( get_current_user_id(), self::AUTO_DECLINED, 1 );
		}
		wp_safe_redirect( remove_query_arg( array( 'vocalstack_update', 'v', '_wpnonce' ) ) );
		exit;
	}

	/**
	 * Turn on automatic updates for this plugin, as the Plugins screen's
	 * "Enable auto-updates" link does, when this user may.
	 */
	public static function turn_on_auto_updates(): bool {
		if ( ! self::can_turn_on_auto_updates() ) {
			return false;
		}
		$plugins = (array) get_site_option( 'auto_update_plugins', array() );
		$plugins = array_values( array_unique( array_merge( $plugins, array( self::basename() ) ) ) );
		return update_site_option( 'auto_update_plugins', $plugins ) || self::auto_updates_on();
	}

	/**
	 * Forget the stale update data once this plugin is updated, so the lock
	 * and notices go away at once.
	 *
	 * @param object               $upgrader The upgrader.
	 * @param array<string, mixed> $extra    What was updated.
	 */
	public static function after_upgrade( $upgrader, $extra ): void {
		unset( $upgrader );
		if ( 'plugin' === ( $extra['type'] ?? '' ) && in_array( self::basename(), (array) ( $extra['plugins'] ?? array() ), true ) ) {
			wp_clean_plugins_cache();
		}
	}

	/**
	 * The screens a notice shows on: patch notices only where the plugin is
	 * managed; minor and major ones on every screen, dismissible (minor) or
	 * gone once updated (major).
	 *
	 * @param string $level patch, minor or major.
	 */
	private static function shows_on_this_screen( string $level ): bool {
		if ( 'patch' !== $level ) {
			return true;
		}
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		$id     = $screen ? (string) $screen->id : '';
		return in_array( $id, array( 'plugins', 'plugins-network', 'update-core', 'update-core-network' ), true ) || str_contains( $id, 'page_' . Admin\SettingsPage::SLUG );
	}

	/**
	 * Print the notices.
	 */
	public static function notice(): void {
		if ( ! current_user_can( 'update_plugins' ) && ! current_user_can( Proxy::CAPABILITY ) ) {
			return;
		}
		$latest = self::latest();
		$level  = self::level( VOCALSTACK_VERSION, $latest );
		if ( 'none' !== $level && self::shows_on_this_screen( $level ) ) {
			$dismissed = (string) get_user_meta( get_current_user_id(), self::DISMISSED, true );
			// A major version that locks can't be put away; one this site can't install yet can.
			$sticky = 'major' === $level && '' === self::blocked_by();
			if ( $sticky || $dismissed !== $latest ) {
				self::print_update( $level, (string) $latest );
			}
		}
		self::print_auto_update_offer();
	}

	/**
	 * The update notice.
	 *
	 * @param string $level  patch, minor or major.
	 * @param string $latest The newer version.
	 */
	private static function print_update( string $level, string $latest ): void {
		$class = array(
			'patch' => 'notice-info',
			'minor' => 'notice-warning',
			'major' => 'notice-error',
		)[ $level ];
		$text  = array(
			/* translators: 1: new version, 2: installed version */
			'patch' => __( 'VocalStack %1$s is available (you have %2$s). It fixes bugs.', 'vocalstack' ),
			/* translators: 1: new version, 2: installed version */
			'minor' => __( 'VocalStack %1$s is available (you have %2$s). Update soon: it brings fixes and new features, and older versions may stop working with VocalStack.', 'vocalstack' ),
			/* translators: 1: new version, 2: installed version */
			'major' => __( 'VocalStack is turned off until you update it. Version %1$s is required (you have %2$s): transcripts, widgets and the VocalStack page are unavailable until then.', 'vocalstack' ),
		)[ $level ];
		// A major version this site can't install yet: warned, not turned off.
		$blocked = 'major' === $level ? self::blocked_text( self::blocked_by() ) : '';
		if ( '' !== $blocked ) {
			/* translators: 1: new version, 2: installed version */
			$text = __( 'VocalStack %1$s is out (you have %2$s), and this version may soon stop working with VocalStack.', 'vocalstack' ) . ' ' . $blocked;
		}
		echo '<div class="notice ' . esc_attr( $class ) . ' vocalstack-update-notice"><p>';
		echo esc_html( sprintf( $text, $latest, VOCALSTACK_VERSION ) );
		echo '</p><p>';
		if ( '' !== $blocked ) {
			// Nothing to click here that would work, so it can be put away until the next version.
			echo '<a href="' . esc_url( self::action_url( 'dismiss', $latest ) ) . '">' . esc_html__( 'Not now', 'vocalstack' ) . '</a></p></div>';
			return;
		}
		if ( current_user_can( 'update_plugins' ) ) {
			echo '<a class="button ' . ( 'patch' === $level ? 'button-secondary' : 'button-primary' ) . '" href="' . esc_url( self::update_url() ) . '">' . esc_html__( 'Update now', 'vocalstack' ) . '</a> ';
		} else {
			echo esc_html__( 'Ask your site administrator to update the VocalStack plugin.', 'vocalstack' ) . ' ';
		}
		if ( 'major' !== $level ) {
			echo '<a href="' . esc_url( self::action_url( 'dismiss', $latest ) ) . '">' . esc_html__( 'Not now', 'vocalstack' ) . '</a>';
		}
		echo '</p></div>';
	}

	/**
	 * The offer to turn on automatic updates, on the VocalStack page and the
	 * Plugins screen, until it is taken or declined.
	 */
	private static function print_auto_update_offer(): void {
		if ( self::auto_updates_on() || ! self::can_turn_on_auto_updates() || get_user_meta( get_current_user_id(), self::AUTO_DECLINED, true ) ) {
			return;
		}
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		$id     = $screen ? (string) $screen->id : '';
		if ( ! in_array( $id, array( 'plugins', 'plugins-network' ), true ) && ! str_contains( $id, 'page_' . Admin\SettingsPage::SLUG ) ) {
			return;
		}
		echo '<div class="notice notice-info vocalstack-auto-update-notice"><p>';
		echo esc_html__( 'Keep VocalStack up to date automatically? WordPress installs new versions as they come out, so the plugin keeps working with VocalStack. You can turn this off on the Plugins screen.', 'vocalstack' );
		echo '</p><p>';
		echo '<a class="button button-primary" href="' . esc_url( self::action_url( 'auto_on' ) ) . '">' . esc_html__( 'Turn on automatic updates', 'vocalstack' ) . '</a> ';
		echo '<a href="' . esc_url( self::action_url( 'auto_no' ) ) . '">' . esc_html__( 'No thanks', 'vocalstack' ) . '</a>';
		echo '</p></div>';
	}

	/**
	 * What runs while the plugin is turned off: a VocalStack page that says
	 * why, and shortcodes that print nothing for visitors (instead of their
	 * raw text). Blocks are left unregistered, so they render nothing.
	 * Transcriptions already running still finish (Jobs keeps polling), so
	 * nothing paid for is lost.
	 */
	public static function register_locked(): void {
		// Who counts as a VocalStack manager, so administrators reach the update screen.
		add_filter( 'user_has_cap', array( Proxy::class, 'grant_to_administrators' ) );
		add_action( 'admin_menu', array( self::class, 'locked_menu' ) );
		$shortcodes = array_merge( array( 'vocalstack_transcript' ), array_map( fn( $t ) => "vocalstack_{$t}", Front\Widgets::TYPES ) );
		foreach ( $shortcodes as $tag ) {
			add_shortcode( $tag, array( self::class, 'locked_output' ) );
		}
	}

	/**
	 * The VocalStack menu, leading to the update screen.
	 */
	public static function locked_menu(): void {
		add_menu_page( __( 'VocalStack', 'vocalstack' ), __( 'VocalStack', 'vocalstack' ), Proxy::CAPABILITY, Admin\SettingsPage::SLUG, array( self::class, 'locked_page' ), Admin\SettingsPage::icon() );
	}

	/**
	 * The update screen. The notice above it says what to do.
	 */
	public static function locked_page(): void {
		echo '<div class="wrap"><h1>' . esc_html__( 'VocalStack', 'vocalstack' ) . '</h1>';
		echo '<p>' . esc_html__( 'A new major version of the VocalStack plugin is out, and this one no longer works. Update the plugin to keep transcribing and to show transcripts and widgets on your site again. Your settings and transcripts are kept.', 'vocalstack' ) . '</p>';
		if ( current_user_can( 'update_plugins' ) ) {
			echo '<p><a class="button button-primary button-hero" href="' . esc_url( self::update_url() ) . '">' . esc_html__( 'Update VocalStack', 'vocalstack' ) . '</a></p>';
		}
		echo '</div>';
	}

	/**
	 * A shortcode while the plugin is off: nothing for visitors, a line for editors.
	 */
	public static function locked_output(): string {
		if ( ! current_user_can( 'edit_posts' ) ) {
			return '';
		}
		return '<p class="vocalstack-update-required"><em>' . esc_html__( 'VocalStack is turned off until the plugin is updated. Visitors see nothing here.', 'vocalstack' ) . '</em></p>';
	}
}
