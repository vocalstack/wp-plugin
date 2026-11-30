<?php
/**
 * The download widget: a transcription's transcript as files.
 *
 * Override: copy to yourtheme/vocalstack/download.php.
 *
 * @package VocalStack
 *
 * @var array<string, mixed> $args {
 *     @type string $attributes The root's attributes, escaped.
 *     @type string $title      A heading, or ''.
 *     @type array  $links      Each: `format`, `label`, `url`.
 * }
 */

defined( 'ABSPATH' ) || exit;
?>
<div <?php echo $args['attributes']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built and escaped by the renderer. ?>>
	<p class="vocalstack-download__title"><?php echo esc_html( '' !== (string) ( $args['title'] ?? '' ) ? $args['title'] : __( 'Download the transcript', 'vocalstack' ) ); ?></p>
	<ul class="vocalstack-download__links">
		<?php foreach ( (array) $args['links'] as $vocalstack_link ) : ?>
			<li><a class="vocalstack-button vocalstack-download__link" href="<?php echo esc_url( $vocalstack_link['url'] ); ?>" rel="nofollow" download><?php echo esc_html( $vocalstack_link['label'] ); ?></a></li>
		<?php endforeach; ?>
	</ul>
</div>
