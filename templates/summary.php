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
 *     @type list<string> $key_points The most important points made, one sentence each (a recording over five minutes), or [].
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
	<?php if ( ! empty( $args['key_points'] ) ) : ?>
		<p class="vocalstack-summary__key-points-title"><?php esc_html_e( 'Key points', 'vocalstack' ); ?></p>
		<ul class="vocalstack-summary__key-points">
			<?php foreach ( (array) $args['key_points'] as $vocalstack_point ) : ?>
				<li class="vocalstack-summary__key-point"><?php echo esc_html( $vocalstack_point ); ?></li>
			<?php endforeach; ?>
		</ul>
	<?php endif; ?>
</div>
