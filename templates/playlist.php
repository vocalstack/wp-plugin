<?php
/**
 * The playlist widget: the transcriptions that carry a tag, each played in place.
 *
 * Override: copy to yourtheme/vocalstack/playlist.php. Keep the root's
 * attributes (`$args['attributes']`) and the `data-part` attributes: the
 * script fills the list and puts the player in the stage.
 *
 * @package VocalStack
 *
 * @var array<string, mixed> $args {
 *     @type string $attributes The root's attributes, escaped.
 *     @type string $title      A heading, or ''.
 * }
 */

defined( 'ABSPATH' ) || exit;
?>
<div <?php echo $args['attributes']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built and escaped by the renderer. ?>>
	<?php if ( '' !== (string) ( $args['title'] ?? '' ) ) : ?>
		<p class="vocalstack-playlist__title"><?php echo esc_html( $args['title'] ); ?></p>
	<?php endif; ?>
	<p class="vocalstack-playlist__status" data-part="status" role="status"><?php esc_html_e( 'Loading…', 'vocalstack' ); ?></p>
	<div class="vocalstack-playlist__player" data-part="stage" hidden></div>
	<ol class="vocalstack-playlist__items" data-part="list" hidden></ol>
</div>
