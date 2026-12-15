<?php
/**
 * The site's content as VocalStack metadata and tags.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Jobs;
use VocalStack\WP\Media;
use VocalStack\WP\Metadata;
use VocalStack\WP\Settings;
use VocalStack\WP\Transcriber\TranscriberError;

final class MetadataTest extends TestCase {

	/**
	 * An audio file attached to a published post.
	 *
	 * @return array{0: int, 1: int} Attachment ID and post ID.
	 */
	private function attached(): array {
		$post = self::factory()->post->create(
			array(
				'post_title'   => 'Sunday service',
				'post_excerpt' => 'A sermon on patience.',
				'post_date'    => '2026-03-01 10:00:00',
				'post_status'  => 'publish',
			)
		);
		$id   = $this->audio();
		wp_update_post(
			array(
				'ID'          => $id,
				'post_parent' => $post,
			)
		);
		return array( $id, $post );
	}

	public function test_a_new_site_sends_the_attachment_id_as_external_id(): void {
		$id = $this->audio();
		Jobs::start( $id );
		$this->assertSame( array( 'externalId' => (string) $id ), $this->vs->args( 'start' )[0]['metadata'] );
		$this->assertSame( array( 'start' ), $this->vs->names() );
	}

	public function test_the_mapping_sends_metadata_and_tags_on_create(): void {
		list( $id, $post ) = $this->attached();
		update_post_meta( $post, 'preacher', 'Ana Pop' );
		update_post_meta( $post, 'episode_no', '12' );
		wp_set_post_tags( $post, array( 'Sermons', 'Patience' ) );
		$this->vs->tags = array(
			array(
				'id'   => 'tag_s',
				'name' => 'sermons',
			),
		);
		Settings::update(
			array(
				'metadata'        => array(
					'recordedAt'  => 'parent_date',
					'description' => 'parent_excerpt',
					'externalUrl' => 'parent_permalink',
					'episode'     => 'parent_meta:episode_no',
					'license'     => 'text:CC BY 4.0',
					'event'       => 'nonsense',
				),
				'metadata_custom' => array(
					array(
						'key'    => 'preacher',
						'source' => 'parent_meta:preacher',
					),
					array(
						'key'    => '9bad',
						'source' => 'title',
					),
				),
				'tag_taxonomies'  => array( 'post_tag' ),
			)
		);
		$this->assertSame( '', Settings::get( 'metadata' )['event'] );

		$data = Jobs::start( $id );

		$sent = $this->vs->args( 'start' )[0]['metadata'];
		$this->assertSame( '2026-03-01T10:00:00Z', $sent['recordedAt'] );
		$this->assertSame( 'A sermon on patience.', $sent['description'] );
		$this->assertSame( get_permalink( $post ), $sent['externalUrl'] );
		$this->assertSame( 12.0, $sent['episode'] );
		$this->assertSame( 'CC BY 4.0', $sent['license'] );
		$this->assertSame( (string) $id, $sent['externalId'] );
		$this->assertSame( array( 'preacher' => 'Ana Pop' ), $sent['custom'] );
		// An existing tag is matched in any case; a missing one is made.
		$this->assertSame( array( 'Patience' ), $this->vs->args( 'create_tag' ) );
		$this->assertSame( array( 'tr_1' ), $this->vs->tagged['tag_s'] );
		$this->assertSame( array( 'tr_1' ), $this->vs->tagged['tag_2'] );
		$this->assertSame( 'Ana Pop', $data['metadata']->custom['preacher'] );
		$this->assertEqualsCanonicalizing( array( 'Sermons', 'Patience' ), $data['tags'] );
		$this->assertSame( '', $data['metadataError'] );
	}

	public function test_a_save_sends_only_what_changed_and_clears_what_is_gone(): void {
		list( $id, $post ) = $this->attached();
		update_post_meta( $post, 'preacher', 'Ana Pop' );
		wp_set_post_tags( $post, array( 'Sermons', 'Patience' ) );
		Settings::update(
			array(
				'metadata'        => array( 'description' => 'parent_excerpt' ),
				'metadata_custom' => array(
					array(
						'key'    => 'preacher',
						'source' => 'parent_meta:preacher',
					),
				),
				'tag_taxonomies'  => array( 'post_tag' ),
			)
		);
		Jobs::start( $id );
		$this->vs->calls = array();

		// Nothing changed: no request.
		wp_update_post(
			array(
				'ID'         => $post,
				'post_title' => 'Renamed',
			)
		);
		$this->assertSame( array(), $this->vs->calls );

		update_post_meta( $post, 'preacher', 'Ion Pop' );
		wp_set_post_tags( $post, array( 'Sermons' ) );
		wp_update_post(
			array(
				'ID'           => $post,
				'post_excerpt' => '',
			)
		);

		$this->assertSame(
			array(
				'transcription_id' => 'tr_1',
				'metadata'         => array(
					'description' => null,
					'custom'      => array( 'preacher' => 'Ion Pop' ),
				),
			),
			$this->vs->args( 'update_metadata' )[0]
		);
		$untag = $this->vs->args( 'tag_transcriptions' );
		$this->assertCount( 1, $untag );
		$this->assertSame( array( 'tr_1' ), $untag[0]['remove'] );
		$this->assertSame( array( 'Sermons' ), Metadata::sent( $id )['tags'] );
	}

	public function test_tags_set_in_vocalstack_are_left_alone(): void {
		list( $id, $post ) = $this->attached();
		Settings::update( array( 'tag_taxonomies' => array( 'post_tag' ) ) );
		Jobs::start( $id );
		$this->vs->tags   = array(
			array(
				'id'   => 'tag_x',
				'name' => 'Featured',
			),
		);
		$this->vs->tagged = array( 'tag_x' => array( 'tr_1' ) );
		wp_set_post_tags( $post, array( 'News' ) );
		wp_update_post( array( 'ID' => $post ) );

		$this->assertSame( array( 'tr_1' ), $this->vs->tagged['tag_x'] );
		$this->assertSame( array( 'News' ), $this->vs->args( 'create_tag' ) );
	}

	public function test_an_external_id_clash_starts_without_it_and_says_so(): void {
		$id                         = $this->audio();
		$this->vs->fail_on['start'] = new TranscriberError( 'externalId is taken', 'conflict', 409 );

		$data = Jobs::start( $id );

		$this->assertSame( 'queued', $data['state'] );
		$starts = $this->vs->args( 'start' );
		$this->assertCount( 2, $starts );
		$this->assertNotSame( $starts[0]['idempotency_key'], $starts[1]['idempotency_key'] );
		$this->assertArrayNotHasKey( 'externalId', $starts[1]['metadata'] );
		$this->assertStringContainsString( (string) $id, $data['metadataError'] );

		// The same clash is not tried again on every save.
		$this->vs->calls = array();
		wp_update_post( array( 'ID' => $id ) );
		$this->assertSame( array(), $this->vs->calls );
	}

	public function test_a_clash_on_save_keeps_the_rest(): void {
		$id = $this->audio();
		Settings::update( array( 'metadata' => array( 'license' => 'text:MIT' ) ) );
		Jobs::start( $id );
		Settings::update(
			array(
				'metadata' => array(
					'externalId' => 'text:shared',
					'license'    => 'text:CC0',
				),
			)
		);
		$this->vs->fail_on['update_metadata'] = new TranscriberError( 'taken', 'conflict', 409 );

		Metadata::sync( $id );

		$patches = $this->vs->args( 'update_metadata' );
		$this->assertCount( 2, $patches );
		$this->assertSame( array( 'license' => 'CC0' ), $patches[1]['metadata'] );
		$this->assertStringContainsString( 'shared', Media::data( $id )['metadataError'] );
		$this->assertSame( (string) $id, Metadata::sent( $id )['metadata']['externalId'] );
	}

	public function test_transcribing_again_moves_the_external_id_to_the_new_transcription(): void {
		$id = $this->audio();
		Jobs::start( $id );
		$this->vs->job = array( 'state' => 'done' );
		Jobs::refresh( $id );
		$this->vs->calls = array();

		Jobs::start( $id );

		$this->assertSame( array( 'update_metadata', 'start' ), $this->vs->names() );
		$this->assertSame( array( 'externalId' => null ), $this->vs->args( 'update_metadata' )[0]['metadata'] );
	}

	public function test_a_refusal_on_save_is_kept_and_retried(): void {
		$id = $this->audio();
		Jobs::start( $id );
		Settings::update( array( 'metadata' => array( 'license' => 'text:CC0' ) ) );
		$this->vs->fail_on['update_metadata'] = new TranscriberError( 'VocalStack is unavailable, try again shortly.', 'unavailable', 503 );

		Metadata::sync( $id );
		$this->assertSame( 'VocalStack is unavailable, try again shortly.', Media::data( $id )['metadataError'] );

		Metadata::sync( $id );
		$this->assertCount( 2, $this->vs->args( 'update_metadata' ) );
		$this->assertSame( '', Media::data( $id )['metadataError'] );
	}

	public function test_typed_values(): void {
		$this->assertSame( '2024-03-05', Metadata::typed( 'recordedAt', '2024-03-05' ) );
		$this->assertNull( Metadata::typed( 'recordedAt', 'not a date' ) );
		$this->assertNull( Metadata::typed( 'episode', 'twelve' ) );
		$this->assertSame( 3.5, Metadata::typed( 'episode', '3.5' ) );
		$this->assertNull( Metadata::typed( 'externalUrl', 'nope' ) );
		$this->assertSame( 'a, b', Metadata::typed( 'event', array( 'a', 'b' ) ) );
	}

	public function test_clean_sources(): void {
		$this->assertSame( 'parent_meta:preacher', Metadata::clean_source( 'parent_meta:Preacher' ) );
		$this->assertSame( 'text:CC BY', Metadata::clean_source( 'text:<b>CC BY</b>' ) );
		$this->assertSame( '', Metadata::clean_source( 'meta:' ) );
		$this->assertSame( '', Metadata::clean_source( 'php:exit' ) );
	}

	public function test_a_file_without_a_transcription_is_never_sent(): void {
		$id = $this->audio();
		$this->assertFalse( Metadata::sync( $id, true ) );
		$this->assertSame( array(), $this->vs->calls );
	}
}
