<?php
/**
 * The clip widget: a quoted stretch of a transcription, with a button that plays it.
 *
 * Override: copy to yourtheme/vocalstack/clip.php. Keep the root's attributes
 * (`$args['attributes']`) and the `data-part` attributes: the script finds
 * the quote, the button and the audio by them.
 *
 * @package VocalStack
 *
 * @var array<string, mixed> $args {
 *     @type string $attributes The root's attributes, escaped.
 *     @type string $text       What is said in the clip ('' for a VocalStack transcription: the script fills it in).
 *     @type string $cite       Who or what is quoted, or ''.
 * }
 */

defined( 'ABSPATH' ) || exit;
?>
<figure <?php echo $args['attributes']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built and escaped by the renderer. ?>>
	<blockquote class="vocalstack-clip__quote" data-part="quote"><?php echo esc_html( (string) $args['text'] ); ?></blockquote>
	<figcaption class="vocalstack-clip__caption">
		<button type="button" class="vocalstack-button vocalstack-clip__play" data-part="play" aria-pressed="false" disabled><?php esc_html_e( 'Play', 'vocalstack' ); ?></button>
		<?php if ( '' !== (string) ( $args['cite'] ?? '' ) ) : ?>
			<cite class="vocalstack-clip__cite"><?php echo esc_html( $args['cite'] ); ?></cite>
		<?php endif; ?>
		<span class="vocalstack-clip__status" data-part="status" role="status"></span>
	</figcaption>
	<audio data-part="media" preload="none" hidden></audio>
</figure>
