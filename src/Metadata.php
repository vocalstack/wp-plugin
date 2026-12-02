<?php
/**
 * The site's content as VocalStack metadata and tags.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

use VocalStack\WP\Transcriber\TranscriberError;

defined( 'ABSPATH' ) || exit;

/**
 * Settings → Transcription → Metadata and tags maps an attachment (and the post
 * it is attached to) onto its transcription's metadata and tags. They are sent
 * with a new transcription and sent again when the file or its post is saved
 * and the values changed. What was last sent is kept on the attachment:
 *
 * - `_vocalstack_meta_sent`: `{ transcriptionId, hash, metadata, tags }`.
 * - `_vocalstack_meta_error`: why the last send was refused, or absent.
 *
 * Only what the plugin sent is ever cleared or untagged: a tag or field set in
 * VocalStack itself stays.
 */
final class Metadata {

	const SENT  = '_vocalstack_meta_sent';
	const ERROR = '_vocalstack_meta_error';

	/** VocalStack's system fields, in its order. */
	const SYSTEM = array( 'recordedAt', 'location', 'event', 'description', 'externalId', 'externalUrl', 'episode', 'license' );

	/** Sources by name; `meta:`, `parent_meta:` and `text:` take a value after the colon. */
	const SOURCES = array( 'id', 'title', 'caption', 'description', 'date', 'file_url', 'attachment_page', 'parent_id', 'parent_title', 'parent_excerpt', 'parent_permalink', 'parent_date' );

	const PREFIXES = array( 'meta', 'parent_meta', 'text' );

	/** The most custom fields the mapping keeps. */
	const MAX_CUSTOM = 30;

	/** The most attachments of one post synced on its save. */
	const MAX_CHILDREN = 20;

	/**
	 * Hooks.
	 */
	public static function register(): void {
		// After terms and meta are saved, in the classic editor and over REST alike.
		add_action( 'wp_after_insert_post', array( self::class, 'on_save' ), 20, 2 );
		add_action( 'admin_notices', array( self::class, 'notice' ) );
	}

	/**
	 * The mapping a new site starts with: the external id is the attachment's ID.
	 *
	 * @return array<string, string>
	 */
	public static function default_map(): array {
		$map               = array_fill_keys( self::SYSTEM, '' );
		$map['externalId'] = 'id';
		return $map;
	}

	/**
	 * A source as saved, or '' when it is not one.
	 *
	 * @param string $source A source.
	 */
	public static function clean_source( string $source ): string {
		$source = trim( $source );
		if ( in_array( $source, self::SOURCES, true ) ) {
			return $source;
		}
		$parts = explode( ':', $source, 2 );
		if ( 2 === count( $parts ) && in_array( $parts[0], self::PREFIXES, true ) ) {
			$value = 'text' === $parts[0] ? sanitize_text_field( $parts[1] ) : sanitize_key( $parts[1] );
			$value = substr( $value, 0, 'text' === $parts[0] ? 500 : 255 );
			return '' === $value ? '' : $parts[0] . ':' . $value;
		}
		return '';
	}

	/**
	 * Whether a key can name a custom field: VocalStack's rule.
	 *
	 * @param string $key The key.
	 */
	public static function is_custom_key( string $key ): bool {
		return (bool) preg_match( '/^[A-Za-z][A-Za-z0-9_]{0,39}$/', $key );
	}

	/**
	 * What the attachment's transcription should carry now.
	 *
	 * @param int $id Attachment ID.
	 * @return array{metadata: array<string, mixed>, tags: list<string>}
	 */
	public static function desired( int $id ): array {
		$metadata = array();
		foreach ( (array) Settings::get( 'metadata' ) as $key => $source ) {
			if ( ! in_array( $key, self::SYSTEM, true ) || '' === (string) $source ) {
				continue;
			}
			$value = self::typed( $key, self::value( $id, (string) $source ) );
			if ( null !== $value ) {
				$metadata[ $key ] = $value;
			}
		}
		$custom = array();
		foreach ( (array) Settings::get( 'metadata_custom' ) as $row ) {
			$value = self::value( $id, (string) ( $row['source'] ?? '' ) );
			if ( null !== $value && self::is_custom_key( (string) ( $row['key'] ?? '' ) ) ) {
				$custom[ (string) $row['key'] ] = $value;
			}
		}
		if ( $custom ) {
			$metadata['custom'] = $custom;
		}

		$tags   = array();
		$parent = (int) wp_get_post_parent_id( $id );
		foreach ( (array) Settings::get( 'tag_taxonomies' ) as $taxonomy ) {
			if ( ! taxonomy_exists( (string) $taxonomy ) ) {
				continue;
			}
			foreach ( array_filter( array( $id, $parent ) ) as $post ) {
				$terms = get_the_terms( $post, (string) $taxonomy );
				foreach ( is_array( $terms ) ? $terms : array() as $term ) {
					$name = trim( html_entity_decode( $term->name, ENT_QUOTES ) );
					if ( '' !== $name ) {
						$tags[ strtolower( $name ) ] = mb_substr( $name, 0, 40 );
					}
				}
			}
		}

		/**
		 * Filters the metadata and tags sent to VocalStack for an attachment.
		 *
		 * @param array{metadata: array<string, mixed>, tags: list<string>} $desired What the mapping gives.
		 * @param int                                                       $id      Attachment ID.
		 */
		$desired = apply_filters(
			'vocalstack_metadata',
			array(
				'metadata' => $metadata,
				'tags'     => array_values( $tags ),
			),
			$id
		);
		return array(
			'metadata' => is_array( $desired['metadata'] ?? null ) ? $desired['metadata'] : array(),
			'tags'     => array_values( array_map( 'strval', (array) ( $desired['tags'] ?? array() ) ) ),
		);
	}

	/**
	 * One source's value for an attachment: a string, a list of strings, or
	 * null when there is none.
	 *
	 * @param int    $id     Attachment ID.
	 * @param string $source A source.
	 * @return string|list<string>|null
	 */
	public static function value( int $id, string $source ) {
		$parent = (int) wp_get_post_parent_id( $id );
		$parts  = explode( ':', $source, 2 );
		switch ( $parts[0] ) {
			case 'id':
				return (string) $id;
			case 'title':
				$value = get_post_field( 'post_title', $id, 'raw' );
				break;
			case 'caption':
				$value = get_post_field( 'post_excerpt', $id, 'raw' );
				break;
			case 'description':
				$value = wp_strip_all_tags( (string) get_post_field( 'post_content', $id, 'raw' ) );
				break;
			case 'date':
				$value = get_post_time( 'c', true, $id );
				break;
			case 'file_url':
				$value = wp_get_attachment_url( $id );
				break;
			case 'attachment_page':
				$value = get_permalink( $id );
				break;
			case 'parent_id':
				return $parent ? (string) $parent : null;
			case 'parent_title':
				$value = $parent ? get_post_field( 'post_title', $parent, 'raw' ) : '';
				break;
			case 'parent_excerpt':
				$value = $parent ? wp_strip_all_tags( (string) get_post_field( 'post_excerpt', $parent, 'raw' ) ) : '';
				break;
			case 'parent_permalink':
				$value = $parent && 'publish' === get_post_status( $parent ) ? get_permalink( $parent ) : '';
				break;
			case 'parent_date':
				$value = $parent ? get_post_time( 'c', true, $parent ) : '';
				break;
			case 'meta':
			case 'parent_meta':
				$post = 'meta' === $parts[0] ? $id : $parent;
				if ( ! $post || '' === ( $parts[1] ?? '' ) ) {
					return null;
				}
				$values = array_values(
					array_filter(
						array_map( fn( $v ) => is_scalar( $v ) ? trim( (string) $v ) : '', get_post_meta( $post, $parts[1], false ) ),
						fn( $v ) => '' !== $v
					)
				);
				if ( count( $values ) > 1 ) {
					return $values;
				}
				$value = $values[0] ?? '';
				break;
			case 'text':
				$value = $parts[1] ?? '';
				break;
			default:
				return null;
		}
		$value = trim( (string) $value );
		return '' === $value ? null : $value;
	}

	/**
	 * A value as VocalStack's system field takes it, or null when it does not fit.
	 *
	 * @param string                   $key   A system field.
	 * @param string|list<string>|null $value The source's value.
	 * @return string|float|null
	 */
	public static function typed( string $key, $value ) {
		if ( null === $value ) {
			return null;
		}
		$value = is_array( $value ) ? implode( ', ', $value ) : $value;
		if ( 'episode' === $key ) {
			return is_numeric( $value ) ? (float) $value : null;
		}
		if ( 'recordedAt' === $key ) {
			if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $value ) ) {
				return $value;
			}
			$time = strtotime( $value );
			return false === $time ? null : gmdate( 'Y-m-d\TH:i:s\Z', $time );
		}
		if ( 'externalUrl' === $key && ! wp_http_validate_url( $value ) ) {
			return null;
		}
		return mb_substr( $value, 0, 'description' === $key ? 5000 : 500 );
	}

	/**
	 * What was last sent for the attachment's current transcription.
	 *
	 * @param int $id Attachment ID.
	 * @return array{transcriptionId: string, hash: string, metadata: array<string, mixed>, tags: list<string>}
	 */
	public static function sent( int $id ): array {
		$sent = get_post_meta( $id, self::SENT, true );
		$sent = is_array( $sent ) ? $sent : array();
		return array(
			'transcriptionId' => (string) ( $sent['transcriptionId'] ?? '' ),
			'hash'            => (string) ( $sent['hash'] ?? '' ),
			'metadata'        => is_array( $sent['metadata'] ?? null ) ? $sent['metadata'] : array(),
			'tags'            => is_array( $sent['tags'] ?? null ) ? array_values( $sent['tags'] ) : array(),
		);
	}

	/**
	 * A fingerprint of what should be sent.
	 *
	 * @param array{metadata: array<string, mixed>, tags: list<string>} $desired What to send.
	 */
	private static function hash( array $desired ): string {
		$tags = array_map( 'strtolower', $desired['tags'] );
		sort( $tags );
		return md5( (string) wp_json_encode( array( $desired['metadata'], $tags ) ) );
	}

	/**
	 * Remember what the transcription now carries.
	 *
	 * @param int                                                       $id               Attachment ID.
	 * @param string                                                    $transcription_id The transcription.
	 * @param array{metadata: array<string, mixed>, tags: list<string>} $desired          What was sent.
	 * @param string|null                                               $hash             The mapping's fingerprint when
	 *                                                                                    part of it was refused.
	 */
	private static function remember( int $id, string $transcription_id, array $desired, ?string $hash = null ): void {
		update_post_meta(
			$id,
			self::SENT,
			wp_slash(
				array(
					'transcriptionId' => $transcription_id,
					'hash'            => $hash ?? self::hash( $desired ),
					'metadata'        => $desired['metadata'],
					'tags'            => $desired['tags'],
				)
			)
		);
	}

	/**
	 * Record why VocalStack refused, or clear it with ''.
	 *
	 * @param int    $id      Attachment ID.
	 * @param string $message Why.
	 */
	private static function set_error( int $id, string $message ): void {
		if ( '' === $message ) {
			delete_post_meta( $id, self::ERROR );
		} else {
			update_post_meta( $id, self::ERROR, wp_slash( $message ) );
		}
	}

	/**
	 * The plain sentence for an external id another transcription has.
	 *
	 * @param string $external_id The id.
	 */
	public static function clash_message( string $external_id ): string {
		/* translators: %s: the external id. */
		return sprintf( __( 'Another transcription in your VocalStack workspace already has the external id “%s”, so this one was saved without it. Change the external id mapping in VocalStack → Settings → Transcription, or clear it on the other transcription.', 'vocalstack' ), $external_id );
	}

	/**
	 * Before a new transcription of the attachment: the earlier one gives up
	 * the external id, so the new one can carry it.
	 *
	 * @param int                  $id       Attachment ID.
	 * @param array<string, mixed> $metadata What the new one will carry.
	 */
	public static function release_external_id( int $id, array $metadata ): void {
		$sent     = self::sent( $id );
		$previous = $sent['transcriptionId'];
		$external = (string) ( $metadata['externalId'] ?? '' );
		if ( '' === $previous || '' === $external || (string) ( $sent['metadata']['externalId'] ?? '' ) !== $external ) {
			return;
		}
		try {
			Plugin::transcriber()->update_metadata( $previous, array( 'externalId' => null ) );
		} catch ( TranscriberError $e ) {
			// Gone or in another workspace: nothing holds the id there.
			unset( $e );
		}
	}

	/**
	 * Start a transcription with the attachment's metadata. A clash on the
	 * external id starts it without one and says so.
	 *
	 * @param int      $id    Attachment ID.
	 * @param callable $start Starts it: `fn( array $metadata ): array`.
	 * @return array{transcriptionId: string}
	 * @throws TranscriberError When VocalStack refused for another reason.
	 */
	public static function start_with( int $id, callable $start ): array {
		$desired = self::desired( $id );
		$hash    = self::hash( $desired );
		self::release_external_id( $id, $desired['metadata'] );
		$error = '';
		try {
			$started = $start( $desired['metadata'] );
		} catch ( TranscriberError $e ) {
			if ( 409 !== $e->http_status || ! isset( $desired['metadata']['externalId'] ) ) {
				throw $e;
			}
			$error = self::clash_message( (string) $desired['metadata']['externalId'] );
			unset( $desired['metadata']['externalId'] );
			$started = $start( $desired['metadata'] );
		}
		$tid = (string) $started['transcriptionId'];
		try {
			self::sync_tags( $tid, $desired['tags'], array() );
		} catch ( TranscriberError $e ) {
			$error           = '' !== $error ? $error : $e->getMessage();
			$desired['tags'] = array();
			$hash            = '';
		}
		self::set_error( $id, $error );
		self::remember( $id, $tid, $desired, $hash );
		return $started;
	}

	/**
	 * Send the attachment's metadata and tags again if they changed since the
	 * last send. Safe to call on every save: no request when nothing changed.
	 *
	 * @param int  $id    Attachment ID.
	 * @param bool $force Send even if nothing seems changed.
	 * @return bool Whether VocalStack was asked.
	 * @throws TranscriberError Never: a refusal is kept as the attachment's error.
	 */
	public static function sync( int $id, bool $force = false ): bool {
		$tid = Media::transcription_id( $id );
		if ( '' === $tid || '' === Settings::api_key() ) {
			return false;
		}
		$desired = self::desired( $id );
		$sent    = self::sent( $id );
		$same_tx = $tid === $sent['transcriptionId'];
		$hash    = self::hash( $desired );
		if ( ! $force && $same_tx && $hash === $sent['hash'] ) {
			return false;
		}
		$before = $same_tx ? $sent : array(
			'metadata' => array(),
			'tags'     => array(),
		);
		$patch  = self::patch( $before['metadata'], $desired['metadata'] );
		try {
			if ( $patch ) {
				try {
					Plugin::transcriber()->update_metadata( $tid, $patch );
				} catch ( TranscriberError $e ) {
					if ( 409 !== $e->http_status || ! array_key_exists( 'externalId', $patch ) ) {
						throw $e;
					}
					$clash = (string) $desired['metadata']['externalId'];
					unset( $patch['externalId'] );
					if ( $patch ) {
						Plugin::transcriber()->update_metadata( $tid, $patch );
					}
					self::sync_tags( $tid, $desired['tags'], $before['tags'] );
					if ( isset( $before['metadata']['externalId'] ) ) {
						$desired['metadata']['externalId'] = $before['metadata']['externalId'];
					} else {
						unset( $desired['metadata']['externalId'] );
					}
					self::remember( $id, $tid, $desired, $hash );
					self::set_error( $id, self::clash_message( $clash ) );
					return true;
				}
			}
			self::sync_tags( $tid, $desired['tags'], $before['tags'] );
		} catch ( TranscriberError $e ) {
			self::set_error( $id, $e->getMessage() );
			return true;
		}
		self::remember( $id, $tid, $desired );
		self::set_error( $id, '' );
		return true;
	}

	/**
	 * The MetadataPatch from what was sent to what should be: changed keys,
	 * and null for keys that were sent and are gone.
	 *
	 * @param array<string, mixed> $before What was sent.
	 * @param array<string, mixed> $after  What should be.
	 * @return array<string, mixed>
	 */
	public static function patch( array $before, array $after ): array {
		$patch = array();
		foreach ( self::SYSTEM as $key ) {
			$old = $before[ $key ] ?? null;
			$new = $after[ $key ] ?? null;
			if ( $old !== $new ) {
				$patch[ $key ] = $new;
			}
		}
		$custom = array();
		$old    = is_array( $before['custom'] ?? null ) ? $before['custom'] : array();
		$new    = is_array( $after['custom'] ?? null ) ? $after['custom'] : array();
		foreach ( array_unique( array_merge( array_keys( $old ), array_keys( $new ) ) ) as $key ) {
			if ( ( $old[ $key ] ?? null ) !== ( $new[ $key ] ?? null ) ) {
				$custom[ $key ] = $new[ $key ] ?? null;
			}
		}
		if ( $custom ) {
			$patch['custom'] = $custom;
		}
		return $patch;
	}

	/**
	 * Tag the transcription with the tags it should have and untag the ones
	 * the plugin put on it that are gone. Tags are matched by name in any
	 * case; a missing one is made.
	 *
	 * @param string   $transcription_id The transcription.
	 * @param string[] $want             Tag names it should carry.
	 * @param string[] $had              Tag names the plugin sent before.
	 * @throws TranscriberError When VocalStack refused.
	 */
	public static function sync_tags( string $transcription_id, array $want, array $had ): void {
		$want_keys = array_combine( array_map( 'strtolower', $want ), $want );
		$had_keys  = array_combine( array_map( 'strtolower', $had ), $had );
		$add       = array_diff_key( $want_keys, $had_keys );
		$remove    = array_diff_key( $had_keys, $want_keys );
		if ( ! $add && ! $remove ) {
			return;
		}
		$client = Plugin::transcriber();
		$known  = array();
		foreach ( $client->tags() as $tag ) {
			$known[ strtolower( (string) ( $tag['name'] ?? '' ) ) ] = (string) ( $tag['id'] ?? '' );
		}
		foreach ( $add as $key => $name ) {
			$tag_id = $known[ $key ] ?? (string) ( $client->create_tag( $name )['id'] ?? '' );
			if ( '' !== $tag_id ) {
				$client->tag_transcriptions( $tag_id, array( $transcription_id ) );
			}
		}
		foreach ( array_keys( $remove ) as $key ) {
			if ( ! empty( $known[ $key ] ) ) {
				$client->tag_transcriptions( $known[ $key ], array(), array( $transcription_id ) );
			}
		}
		Widgets\Library::flush();
	}

	/**
	 * A post or attachment was saved: send what changed for it, or for the
	 * audio and video attached to it.
	 *
	 * @param int      $post_id The post.
	 * @param \WP_Post $post    The post.
	 */
	public static function on_save( int $post_id, $post ): void {
		if ( ! $post instanceof \WP_Post || wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) || '' === Settings::api_key() ) {
			return;
		}
		if ( 'attachment' === $post->post_type ) {
			self::sync( $post_id );
			return;
		}
		$children = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_parent'    => $post_id,
				'post_status'    => array( 'inherit', 'private' ),
				'fields'         => 'ids',
				'posts_per_page' => self::MAX_CHILDREN,
				'meta_key'       => Media::TRANSCRIPTION_ID, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- Few rows carry it.
				'meta_compare'   => 'EXISTS',
			)
		);
		foreach ( $children as $child ) {
			self::sync( (int) $child );
		}
	}

	/**
	 * On an attachment's or post's edit screen: why the last send was refused.
	 */
	public static function notice(): void {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		$post   = get_post();
		if ( ! $screen || 'post' !== $screen->base || ! $post || ! current_user_can( 'edit_post', $post->ID ) ) {
			return;
		}
		$ids = 'attachment' === $post->post_type ? array( $post->ID ) : get_children(
			array(
				'post_parent' => $post->ID,
				'post_type'   => 'attachment',
				'fields'      => 'ids',
				'numberposts' => self::MAX_CHILDREN,
			)
		);
		foreach ( (array) $ids as $id ) {
			$error = (string) get_post_meta( (int) $id, self::ERROR, true );
			if ( '' !== $error ) {
				printf(
					'<div class="notice notice-warning"><p><strong>%s</strong> %s</p></div>',
					/* translators: %s: the file's title. */
					esc_html( sprintf( __( 'VocalStack, %s:', 'vocalstack' ), get_the_title( (int) $id ) ) ),
					esc_html( $error )
				);
			}
		}
	}
}
