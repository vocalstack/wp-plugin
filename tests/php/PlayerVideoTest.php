<?php
/**
 * "Show the video": what picture the Player gets for a transcription.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Media;
use VocalStack\WP\Widgets\PlayerRoutes;
use VocalStack\WP\Widgets\Widgets;

final class PlayerVideoTest extends \WP_UnitTestCase {

	private function transcription( array $job ): array {
		return array(
			'id'  => 'tr_1',
			'job' => $job,
		);
	}

	public function test_a_stored_video_plays_from_vocalstack_with_the_media_token(): void {
		$video = PlayerRoutes::video(
			$this->transcription(
				array(
					'hasVideo' => true,
					'source'   => array( 'mime' => 'video/mp4' ),
				)
			),
			'tok en'
		);
		$this->assertSame( 'file', $video['kind'] );
		$this->assertSame( 'https://api.vocalstack.com/v1/transcriptions/tr_1/audio?kind=video&media=tok%20en', $video['url'] );
		$this->assertSame( 'video/mp4', $video['mime'] );
		$this->assertSame( 0.0, $video['offset'] );
	}

	public function test_a_youtube_link_plays_in_youtubes_player_from_where_it_was_transcribed(): void {
		$video = PlayerRoutes::video(
			$this->transcription(
				array(
					'source' => array(
						'site'    => 'youtube',
						'embedId' => '1D8URFzXlmk',
						'url'     => 'https://www.youtube.com/watch?v=1D8URFzXlmk',
					),
					'crop'   => array( 'startS' => 90.5 ),
				)
			),
			'tok'
		);
		$this->assertSame(
			array(
				'kind'   => 'youtube',
				'id'     => '1D8URFzXlmk',
				'offset' => 90.5,
			),
			$video
		);
	}

	public function test_an_embed_id_that_is_not_a_youtube_id_is_not_embedded(): void {
		$this->assertNull(
			PlayerRoutes::video(
				$this->transcription(
					array(
						'source' => array(
							'site'    => 'youtube',
							'embedId' => '"><script>',
						),
					)
				),
				'tok'
			)
		);
	}

	public function test_audio_and_other_sites_have_no_picture(): void {
		$this->assertNull( PlayerRoutes::video( $this->transcription( array( 'source' => array( 'mime' => 'audio/mpeg' ) ) ), 'tok' ) );
		$this->assertNull(
			PlayerRoutes::video(
				$this->transcription(
					array(
						'source'       => array(
							'site'    => 'vimeo',
							'embedId' => '76979871',
						),
						'videoNotKept' => true,
					)
				),
				'tok'
			)
		);
		$this->assertNull( PlayerRoutes::video( array( 'id' => 'tr_live' ), 'tok' ) );
	}

	public function test_the_sites_own_media_library_video_plays_when_it_is_public(): void {
		$id = self::factory()->attachment->create(
			array(
				'post_mime_type' => 'video/mp4',
				'guid'           => 'http://example.org/wp-content/uploads/talk.mp4',
			)
		);
		update_post_meta( $id, '_wp_attached_file', 'talk.mp4' );
		update_post_meta( $id, Media::TRANSCRIPTION_ID, 'tr_1' );
		$video = PlayerRoutes::video( $this->transcription( array( 'source' => array( 'mime' => 'video/mp4' ) ) ), 'tok' );
		$this->assertSame( 'file', $video['kind'] );
		$this->assertStringEndsWith( 'talk.mp4', $video['url'] );

		// Attached to a draft: not shown, even to an editor (the answer is cached for everyone).
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		wp_update_post(
			array(
				'ID'          => $id,
				'post_parent' => self::factory()->post->create( array( 'post_status' => 'draft' ) ),
			)
		);
		$this->assertNull( PlayerRoutes::video( $this->transcription( array() ), 'tok' ) );
	}

	public function test_show_the_video_is_on_by_default_and_can_be_turned_off(): void {
		$this->assertTrue( Widgets::options( 'player', array() )['video'] );
		$this->assertFalse( Widgets::options( 'player', array( 'video' => '0' ) )['video'] );
	}
}
