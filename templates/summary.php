<?php
/**
 * The summary widget: VocalStack's title and summary of a transcription.
 *
 * Override: copy to yourtheme/vocalstack/summary.php.
 *
 * @package VocalStack
 *
 * @var array<string, mixed> $args {
 *     @type string       $attributes The root's attributes, escaped.
 *     @type string       $heading    The summary's title, or '' to leave it out.
 *     @type list<string> $paragraphs The summary.
 * }
 */

defined( 'ABSPATH' ) || exit;
?>
<div <?php echo $args['attributes']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built and escaped by the renderer. ?>>
	<?php if ( '' !== (string) ( $args['heading'] ?? '' ) ) : ?>
		<p class="vocalstack-summary__title"><?php echo esc_html( $args['heading'] ); ?></p>
	<?php endif; ?>
	<?php foreach ( (array) $args['paragraphs'] as $vocalstack_paragraph ) : ?>
		<p class="vocalstack-summary__paragraph"><?php echo esc_html( $vocalstack_paragraph ); ?></p>
	<?php endforeach; ?>
</div>
