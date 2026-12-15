<?php
/**
 * Update notices, the major-version lock, and the automatic updates offer.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Jobs;
use VocalStack\WP\Updates;

/**
 * Updates.
 */
final class UpdatesTest extends TestCase {

	public function tear_down(): void {
		delete_site_transient( 'update_plugins' );
		delete_site_option( 'auto_update_plugins' );
		set_current_screen( 'front' );
		parent::tear_down();
	}

	/**
	 * Make WordPress's update check say `$version` is on WordPress.org.
	 *
	 * @param string $version The newer version.
	 */
	private function offer( string $version, array $more = array() ): void {
		$updates           = new \stdClass();
		$updates->response = array( Updates::basename() => (object) ( array( 'new_version' => $version ) + $more ) );
		set_site_transient( 'update_plugins', $updates );
	}
	/**
	 * Major, minor and patch parts of the installed version, one up.
	 *
	 * @return array{0: string, 1: string, 2: string}
	 */
	private function next(): array {
		list( $a, $b, $c ) = array_map( 'intval', array_pad( explode( '.', VOCALSTACK_VERSION ), 3, 0 ) );
		return array( ( $a + 1 ) . '.0.0', "{$a}." . ( $b + 1 ) . '.0', "{$a}.{$b}." . ( $c + 1 ) );
	}

	private function notices(): string {
		ob_start();
		Updates::notice();
		return (string) ob_get_clean();
	}

	public function test_how_far_behind(): void {
		$this->assertSame( 'none', Updates::level( '1.2.3', null ) );
		$this->assertSame( 'none', Updates::level( '1.2.3', '1.2.3' ) );
		$this->assertSame( 'none', Updates::level( '1.2.3', '1.2.2' ) );
		$this->assertSame( 'patch', Updates::level( '1.2.3', '1.2.4' ) );
		$this->assertSame( 'minor', Updates::level( '1.2.3', '1.3.0' ) );
		$this->assertSame( 'minor', Updates::level( '0.7.0', '0.8.1' ) );
		$this->assertSame( 'major', Updates::level( '1.9.9', '2.0.0' ) );
		$this->assertSame( 'major', Updates::level( '0.7.0', '1.0.0' ) );
		$this->assertSame( 'patch', Updates::level( '1.2', '1.2.1' ), 'a missing part is 0' );
		$this->assertSame( 'minor', Updates::level( '1.2.3', '1.3.0-beta' ) );
	}

	public function test_the_newer_version_comes_from_wordpress_update_check(): void {
		$this->assertNull( Updates::latest() );
		$this->offer( '99.0.0' );
		$this->assertSame( '99.0.0', Updates::latest() );
		$this->offer( VOCALSTACK_VERSION );
		$this->assertNull( Updates::latest(), 'the same version is not newer' );
	}

	public function test_only_a_major_version_locks_the_plugin(): void {
		list( $major, $minor, $patch ) = $this->next();
		$this->assertFalse( Updates::locked() );
		$this->offer( $patch );
		$this->assertFalse( Updates::locked() );
		$this->offer( $minor );
		$this->assertFalse( Updates::locked() );
		$this->offer( $major );
		$this->assertTrue( Updates::locked() );
	}

	public function test_a_major_version_this_site_cannot_install_warns_instead_of_locking(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		set_current_screen( 'dashboard' );
		$major = $this->next()[0];

		// It needs a PHP this site doesn't run: WordPress would refuse the update.
		$this->offer( $major, array( 'requires_php' => '99.0' ) );
		$this->assertFalse( Updates::locked() );
		$html = $this->notices();
		$this->assertStringContainsString( 'notice-error', $html );
		$this->assertStringContainsString( 'PHP 99.0', $html );
		$this->assertStringNotContainsString( 'Update now', $html, 'an update that would fail is not offered' );
		$this->assertStringContainsString( 'Not now', $html, 'a warning that can only wait can be put away' );
		update_user_meta( get_current_user_id(), Updates::DISMISSED, $major );
		$this->assertStringNotContainsString( 'vocalstack-update-notice', $this->notices() );
		delete_user_meta( get_current_user_id(), Updates::DISMISSED );

		// Or a WordPress it doesn't run.
		$this->offer( $major, array( 'requires' => '99.0' ) );
		$this->assertFalse( Updates::locked() );
		$this->assertStringContainsString( 'WordPress 99.0', $this->notices() );

		// Or plugins can't be updated from this dashboard (deployed by the host or from git).
		$this->offer( $major );
		add_filter( 'file_mod_allowed', '__return_false' );
		$this->assertFalse( Updates::locked() );
		$this->assertStringContainsString( 'whoever deploys this site', $this->notices() );
		remove_filter( 'file_mod_allowed', '__return_false' );

		// Installable here: locked.
		$this->offer( $major, array( 'requires_php' => '7.4', 'requires' => '6.0' ) );
		$this->assertTrue( Updates::locked() );
	}

	public function test_a_locked_plugin_starts_no_transcription(): void {
		$this->offer( $this->next()[0] );
		$result = Jobs::start( $this->audio() );
		$this->assertWPError( $result );
		$this->assertSame( 'vocalstack_update_required', $result->get_error_code() );
		$this->assertSame( array(), $this->vs->calls, 'nothing reached VocalStack' );
	}

	public function test_notices_grow_with_how_far_behind(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		list( $major, $minor, $patch ) = $this->next();
		set_current_screen( 'dashboard' );

		$this->offer( $patch );
		$this->assertSame( '', $this->notices(), 'a patch is not mentioned on every screen' );
		set_current_screen( 'plugins' );
		$this->assertStringContainsString( 'notice-info', $this->notices() );
		$this->assertStringContainsString( 'Not now', $this->notices() );

		set_current_screen( 'dashboard' );
		$this->offer( $minor );
		$html = $this->notices();
		$this->assertStringContainsString( 'notice-warning', $html );
		$this->assertStringContainsString( 'Update now', $html );
		$this->assertStringContainsString( 'Not now', $html );

		$this->offer( $major );
		$html = $this->notices();
		$this->assertStringContainsString( 'notice-error', $html );
		$this->assertStringContainsString( 'turned off until you update it', $html );
		$this->assertStringNotContainsString( 'Not now', $html, 'a major version cannot be dismissed' );
	}

	public function test_a_dismissed_version_stays_quiet_until_the_next_one(): void {
		$user = self::factory()->user->create( array( 'role' => 'administrator' ) );
		wp_set_current_user( $user );
		set_current_screen( 'dashboard' );
		list( $major, $minor ) = $this->next();
		$this->offer( $minor );
		update_user_meta( $user, Updates::DISMISSED, $minor );
		$this->assertStringNotContainsString( 'vocalstack-update-notice', $this->notices() );
		$next = preg_replace( '/\.0$/', '.1', $minor );
		$this->offer( $next );
		$this->assertStringContainsString( 'vocalstack-update-notice', $this->notices() );
		$this->offer( $major );
		update_user_meta( $user, Updates::DISMISSED, $major );
		$this->assertStringContainsString( 'notice-error', $this->notices(), 'a major version shows even if dismissed' );
	}

	public function test_users_who_cannot_update_are_told_to_ask(): void {
		$user = self::factory()->user->create( array( 'role' => 'editor' ) );
		get_user_by( 'id', $user )->add_cap( 'vocalstack_manage' );
		wp_set_current_user( $user );
		set_current_screen( 'dashboard' );
		$this->offer( $this->next()[1] );
		$html = $this->notices();
		$this->assertStringContainsString( 'Ask your site administrator', $html );
		$this->assertStringNotContainsString( 'Update now', $html );
	}

	public function test_automatic_updates_are_offered_never_turned_on_by_themselves(): void {
		// The test site allows no file changes; a real one usually does.
		add_filter( 'plugins_auto_update_enabled', '__return_true' );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		if ( is_multisite() ) {
			grant_super_admin( get_current_user_id() );
		}
		$this->assertFalse( Updates::auto_updates_on() );
		set_current_screen( 'plugins' );
		$this->assertStringContainsString( 'Turn on automatic updates', $this->notices() );
		$this->assertFalse( Updates::auto_updates_on(), 'showing the offer changes nothing' );

		$this->assertTrue( Updates::turn_on_auto_updates() );
		$this->assertTrue( Updates::auto_updates_on() );
		$this->assertStringNotContainsString( 'Turn on automatic updates', $this->notices() );
	}

	public function test_declining_automatic_updates_hides_the_offer(): void {
		add_filter( 'plugins_auto_update_enabled', '__return_true' );
		$user = self::factory()->user->create( array( 'role' => 'administrator' ) );
		wp_set_current_user( $user );
		set_current_screen( 'plugins' );
		update_user_meta( $user, Updates::AUTO_DECLINED, 1 );
		$this->assertStringNotContainsString( 'Turn on automatic updates', $this->notices() );
	}

	public function test_no_offer_where_wordpress_does_not_auto_update_plugins(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		add_filter( 'plugins_auto_update_enabled', '__return_false' );
		set_current_screen( 'plugins' );
		$this->assertStringNotContainsString( 'Turn on automatic updates', $this->notices() );
		$this->assertFalse( Updates::turn_on_auto_updates() );
	}

	public function test_while_locked_shortcodes_print_nothing_for_visitors(): void {
		global $shortcode_tags;
		$before = $shortcode_tags;
		try {
			Updates::register_locked();
			wp_set_current_user( 0 );
			$this->assertSame( '', do_shortcode( '[vocalstack_player transcription="x"]' ) );
			$this->assertSame( '', do_shortcode( '[vocalstack_transcript]' ) );
			wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
			$this->assertStringContainsString( 'turned off until the plugin is updated', do_shortcode( '[vocalstack_player]' ) );

			// Administrators still reach the VocalStack page, which now leads to the update.
			wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
			$this->assertTrue( current_user_can( 'vocalstack_manage' ) );
		} finally {
			// The plugin's real shortcodes, for the tests after this one.
			$shortcode_tags = $before; // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- Restoring what the test changed.
			remove_action( 'admin_menu', array( Updates::class, 'locked_menu' ) );
		}
	}
}
