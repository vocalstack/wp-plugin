<?php
/**
 * The search widget: search what was said in the transcriptions that carry a tag.
 *
 * Override: copy to yourtheme/vocalstack/search.php. Keep the root's
 * attributes (`$args['attributes']`) and the `data-part` attributes: the
 * script finds the form, the status line, the results and the player by them.
 *
 * @package VocalStack
 *
 * @var array<string, mixed> $args {
 *     @type string $attributes  The root's attributes, escaped.
 *     @type string $title       A heading, or ''.
 *     @type string $placeholder The field's placeholder.
 * }
 */

defined( 'ABSPATH' ) || exit;
?>
<div <?php echo $args['attributes']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built and escaped by the renderer. ?>>
	<?php if ( '' !== (string) ( $args['title'] ?? '' ) ) : ?>
		<p class="vocalstack-search__title"><?php echo esc_html( $args['title'] ); ?></p>
	<?php endif; ?>
	<form class="vocalstack-search__form" data-part="form" role="search">
		<label class="vocalstack-sr-only" for="<?php echo esc_attr( $args['field_id'] ); ?>"><?php esc_html_e( 'Search what was said', 'vocalstack' ); ?></label>
		<input class="vocalstack-search__field" data-part="field" id="<?php echo esc_attr( $args['field_id'] ); ?>" type="search" minlength="2" maxlength="120" required placeholder="<?php echo esc_attr( $args['placeholder'] ); ?>">
		<button type="submit" class="vocalstack-button"><?php esc_html_e( 'Search', 'vocalstack' ); ?></button>
	</form>
	<p class="vocalstack-search__status" data-part="status" role="status"></p>
	<ol class="vocalstack-search__results" data-part="results" hidden></ol>
	<div class="vocalstack-search__player" data-part="stage" hidden></div>
</div>
