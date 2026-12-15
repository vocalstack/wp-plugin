<?php
/**
 * The read-only widgets (search, playlist, summary, download, clip) and the
 * account features beside them, against a fake VocalStack under the real SDK.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Connect;
use VocalStack\WP\Front\Widgets as FrontWidgets;
use VocalStack\WP\Plugin;
use VocalStack\WP\Rest\Proxy;
use VocalStack\WP\Settings;
use VocalStack\WP\Widgets\Library;
use VocalStack\WP\Widgets\Widgets;

final class LibraryTest extends \WP_UnitTestCase {

	private FakeHttp $http;

	public function set_up(): void {
		parent::set_up();
		$this->http = new FakeHttp();
		add_filter( 'vocalstack_http_client', fn() => $this->http );
		Settings::set_api_key( 'vs_key_library' );
		Settings::update( array( 'public_tags' => array( 'tag_1' ) ) );
		Plugin::reset_transcriber();
		$this->http->on(
			'GET',
			'/v1/tags',
			200,
			array(
				'tags' => array(
					array(
						'id'   => 'tag_1',
						'name' => 'Published',
					),
					array(
						'id'   => 'tag_2',
						'name' => 'Internal',
					),
				),
			)
		);
		wp_set_current_user( 0 );
	}

	public function tear_down(): void {
		Plugin::reset_transcriber();
		parent::tear_down();
	}

	private function call( string $route, array $params = array(), string $method = 'GET' ): \WP_REST_Response {
		$request = new \WP_REST_Request( $method, '/vocalstack/v1/' . $route );
		if ( 'POST' === $method ) {
			$request->set_header( 'content-type', 'application/json' );
			$request->set_body( (string) wp_json_encode( $params ) );
		} else {
			$request->set_query_params( $params );
		}
		return rest_get_server()->dispatch( $request );
	}

	private function ticket( string $type, array $options = array() ): string {
		return Widgets::ticket( $type, Widgets::options( $type, $options ) );
	}

	private function sent( string $call ): array {
		return array_values( array_filter( $this->http->sent, fn( $r ) => $r['method'] . ' ' . $r['path'] === $call ) );
	}

	private function vocalstack_finds( array $hits ): void {
		$this->http->on( 'GET', '/v1/search', 200, array( 'hits' => $hits ) );
	}

	private function hit( string $text = 'We unplugged the server.' ): array {
		return array(
			'transcriptionId' => 'tr_1',
			'linkName'        => 'Episode one',
			'sentenceId'      => 4,
			'mediaStart'      => 27.635,
			'text'            => $text,
		);
	}

	public function test_search_looks_only_inside_the_widgets_tag(): void {
		$this->vocalstack_finds( array( $this->hit() ) );

		$response = $this->call(
			'widgets/search',
			array(
				'ticket' => $this->ticket( 'search', array( 'tag' => 'published' ) ),
				'q'      => 'server',
			)
		);

		$this->assertSame( 200, $response->get_status() );
		$this->assertSame( 'tr_1', $response->get_data()['hits'][0]['transcription'] );
		$this->assertSame( 27.64, $response->get_data()['hits'][0]['start'] );
		parse_str( $this->sent( 'GET /v1/search' )[0]['query'], $query );
		$this->assertSame( 'tag_1', $query['tag'], 'the tag is sent by its id, so a name can never widen the search' );
		$this->assertSame( 'server', $query['q'] );
	}

	public function test_search_without_a_tag_the_account_has_asks_vocalstack_nothing(): void {
		$this->vocalstack_finds( array( $this->hit() ) );
		// No tag, a tag the account doesn't have, and a real tag the administrator has not published.
		foreach ( array( array(), array( 'tag' => 'nope' ), array( 'tag' => 'Internal' ), array( 'tag' => 'tag_2' ) ) as $options ) {
			$response = $this->call(
				'widgets/search',
				array(
					'ticket' => $this->ticket( 'search', $options ),
					'q'      => 'server',
				)
			);
			$this->assertSame( 503, $response->get_status() );
		}
		$this->assertSame( array(), $this->sent( 'GET /v1/search' ) );
	}

	public function test_search_refuses_another_widgets_ticket_and_short_queries(): void {
		$this->vocalstack_finds( array( $this->hit() ) );
		$this->assertSame(
			400,
			$this->call(
				'widgets/search',
				array(
					'ticket' => $this->ticket( 'playlist', array( 'tag' => 'published' ) ),
					'q'      => 'server',
				)
			)->get_status()
		);
		$this->assertSame(
			400,
			$this->call(
				'widgets/search',
				array(
					'ticket' => $this->ticket( 'search', array( 'tag' => 'published' ) ),
					'q'      => 'a',
				)
			)->get_status()
		);
		$this->assertSame( array(), $this->sent( 'GET /v1/search' ) );
	}

	public function test_a_repeated_search_is_answered_from_the_cache(): void {
		$this->vocalstack_finds( array( $this->hit() ) );
		$params = array(
			'ticket' => $this->ticket( 'search', array( 'tag' => 'published' ) ),
			'q'      => 'Server',
		);
		$this->call( 'widgets/search', $params );
		$this->call( 'widgets/search', array( 'q' => 'server  ' ) + $params );
		$this->assertCount( 1, $this->sent( 'GET /v1/search' ) );
	}

	public function test_a_visitor_gets_a_limited_number_of_new_searches_a_minute(): void {
		$this->vocalstack_finds( array() );
		$ticket = $this->ticket( 'search', array( 'tag' => 'published' ) );
		for ( $i = 0; $i < 20; $i++ ) {
			$this->assertSame(
				200,
				$this->call(
					'widgets/search',
					array(
						'ticket' => $ticket,
						'q'      => "query $i",
					)
				)->get_status()
			);
		}
		$this->assertSame(
			429,
			$this->call(
				'widgets/search',
				array(
					'ticket' => $ticket,
					'q'      => 'one more',
				)
			)->get_status()
		);
		$this->assertCount( 20, $this->sent( 'GET /v1/search' ) );
	}

	public function test_search_by_meaning_adds_lines_the_words_did_not_find(): void {
		$this->vocalstack_finds( array( $this->hit() ) );
		$this->http->on(
			'GET',
			'/v1/search/vector',
			200,
			array(
				'hits' => array(
					$this->hit(),
					array(
						'transcriptionId' => 'tr_1',
						'linkName'        => 'Episode one',
						'sentenceId'      => 9,
						'mediaStart'      => 61.0,
						'text'            => 'The machine was switched off.',
					),
				),
			)
		);

		$hits = $this->call(
			'widgets/search',
			array(
				'ticket' => $this->ticket(
					'search',
					array(
						'tag'     => 'published',
						'meaning' => '1',
					)
				),
				'q'      => 'server',
			)
		)->get_data()['hits'];

		$this->assertSame( array( 4, 9 ), array_column( $hits, 'sentence' ) );
		parse_str( $this->sent( 'GET /v1/search/vector' )[0]['query'], $query );
		$this->assertSame( 'tag_1', $query['tag'] );
	}

	public function test_a_player_opens_only_for_a_transcription_that_carries_the_tag(): void {
		$this->http
			->on(
				'GET',
				'/v1/transcriptions/tr_1',
				200,
				array(
					'id'   => 'tr_1',
					'tags' => array( array( 'id' => 'tag_1' ) ),
				)
			)
			->on(
				'GET',
				'/v1/transcriptions/tr_2',
				200,
				array(
					'id'   => 'tr_2',
					'tags' => array( array( 'id' => 'tag_9' ) ),
				)
			);
		$ticket = $this->ticket( 'search', array( 'tag' => 'published' ) );

		$tagged = $this->call(
			'widgets/library/player',
			array(
				'ticket'        => $ticket,
				'transcription' => 'tr_1',
			)
		);
		$this->assertSame( 200, $tagged->get_status() );
		$this->assertStringContainsString( 'vocalstack-player', $tagged->get_data()['html'] );

		$other = $this->call(
			'widgets/library/player',
			array(
				'ticket'        => $ticket,
				'transcription' => 'tr_2',
			)
		);
		$this->assertSame( 404, $other->get_status() );
	}

	public function test_a_player_a_hit_opened_stops_when_the_transcription_is_untagged(): void {
		$this->http
			->on(
				'GET',
				'/v1/transcriptions/tr_1',
				200,
				array(
					'id'   => 'tr_1',
					'tags' => array( array( 'id' => 'tag_1' ) ),
				)
			)
			->on(
				'GET',
				'/v1/transcriptions/tr_1',
				200,
				array(
					'id'   => 'tr_1',
					'tags' => array(),
				)
			)
			->on( 'GET', '/v1/transcriptions/tr_1/media-token', 200, array( 'token' => 'mt' ) )
			->on( 'GET', '/v1/transcriptions/tr_1/transcript', 200, array( 'sentences' => array() ) );
		$html = $this->call(
			'widgets/library/player',
			array(
				'ticket'        => $this->ticket( 'search', array( 'tag' => 'published' ) ),
				'transcription' => 'tr_1',
			)
		)->get_data()['html'];
		$this->assertSame( 1, preg_match( '/data-vocalstack="([^"]+)"/', $html, $m ) );
		$ticket = json_decode( html_entity_decode( $m[1] ), true )['ticket'];

		$this->assertSame( 200, $this->call( 'widgets/player/source', array( 'ticket' => $ticket ) )->get_status() );

		// The administrator takes the tag off: the caches are flushed, as the pass-through does on a write.
		Library::flush();
		$this->assertSame( 404, $this->call( 'widgets/player/source', array( 'ticket' => $ticket ) )->get_status() );
	}

	public function test_guessing_transcription_ids_is_metered(): void {
		$ticket = $this->ticket( 'search', array( 'tag' => 'published' ) );
		for ( $i = 0; $i < 30; $i++ ) {
			$this->assertSame(
				404,
				$this->call(
					'widgets/library/player',
					array(
						'ticket'        => $ticket,
						'transcription' => "guess$i",
					)
				)->get_status()
			);
		}
		$this->assertSame(
			429,
			$this->call(
				'widgets/library/player',
				array(
					'ticket'        => $ticket,
					'transcription' => 'guess-more',
				)
			)->get_status()
		);
	}

	public function test_playlist_lists_what_is_finished(): void {
		$this->http->on(
			'GET',
			'/v1/transcriptions',
			200,
			array(
				'transcriptions' => array(
					array(
						'id'        => 'tr_done',
						'name'      => 'Episode one',
						'createdAt' => '2026-11-01T10:00:00Z',
						'job'       => array(
							'state'  => 'done',
							'source' => array( 'durationS' => 120 ),
						),
					),
					array(
						'id'   => 'tr_running',
						'name' => 'Episode two',
						'job'  => array( 'state' => 'transcribing' ),
					),
					array(
						'id'        => 'tr_live',
						'name'      => 'Live',
						'live'      => true,
						'state'     => 'finalized',
						'title'     => 'A talk',
						'durationS' => 60,
					),
					array(
						'id'    => 'tr_on_air',
						'name'  => 'On air',
						'live'  => true,
						'state' => 'live',
					),
				),
			)
		);

		$items = $this->call( 'widgets/playlist', array( 'ticket' => $this->ticket( 'playlist', array( 'tag' => 'tag_1' ) ) ) )->get_data()['items'];

		$this->assertSame( array( 'tr_done', 'tr_live' ), array_column( $items, 'id' ) );
		$this->assertSame( array( 'Episode one', 'A talk' ), array_column( $items, 'title' ) );
		parse_str( $this->sent( 'GET /v1/transcriptions' )[0]['query'], $query );
		$this->assertSame( 'tag_1', $query['tag'] );
	}

	public function test_a_download_serves_only_the_formats_the_widget_offers(): void {
		$this->http->on( 'GET', '/v1/transcriptions/tr_1/export', 200, 'Hello there.' );
		$widget = Widgets::options(
			'download',
			array(
				'source'  => 'transcription',
				'id'      => 'tr_1',
				'formats' => 'txt,json,xlsx',
			)
		);

		$this->assertSame( array( 'txt' ), Widgets::download_formats( $widget['formats'] ), 'json and xlsx are not for visitors' );
		$this->assertWPError( Library::file( $widget, 'srt' ) );
		$this->assertSame( array(), $this->sent( 'GET /v1/transcriptions/tr_1/export' ) );

		$file = Library::file( $widget, 'txt' );
		$this->assertSame( 'text/plain', $file['type'] );
		$this->assertSame( 'transcript.txt', $file['name'] );
		$this->assertSame( $file['body'], Library::file( $widget, 'txt' )['body'] );
		$this->assertCount( 1, $this->sent( 'GET /v1/transcriptions/tr_1/export' ), 'the second download comes from the cache' );
	}

	public function test_words_are_timed_per_sentence_from_the_segments_it_spans(): void {
		$word       = fn( float $start, float $end, string $text ) => array(
			'start' => $start,
			'end'   => $end,
			'text'  => $text,
		);
		$transcript = array(
			'segments'  => array(
				array(
					'seq'   => 0,
					'words' => array( $word( 0.0, 0.4, 'We' ), $word( 0.4, 1.0, 'unplugged' ) ),
				),
				array(
					'seq'   => 1,
					// The segment holds the end of one sentence and the start of the next.
					'words' => array( $word( 1.0, 1.5, 'it.' ), $word( 2.0, 2.4, 'Then' ), $word( 2.4, 3.0, 'nothing.' ) ),
				),
			),
			'sentences' => array(
				array(
					'sentenceId' => 0,
					'start'      => 0.0,
					'end'        => 1.5,
					'seqs'       => array( 0, 1 ),
					'text'       => 'We unplugged it.',
				),
				array(
					'sentenceId' => 1,
					'start'      => 2.0,
					'end'        => 3.0,
					'seqs'       => array( 1 ),
					// Corrected since: its words no longer spell it, so it is highlighted as a whole.
					'text'       => 'Then, nothing happened.',
				),
			),
		);

		$words = \VocalStack\WP\Text::words( $transcript );

		$this->assertSame( array( 'We', 'unplugged', 'it.' ), array_column( $words[0], 2 ) );
		$this->assertSame( 1.0, $words[0][2][0] );
		$this->assertArrayNotHasKey( 1, $words );
		$sentences = \VocalStack\WP\Widgets\RecordRoutes::sentences( $transcript );
		$this->assertCount( 3, $sentences[0]['words'] );
		$this->assertArrayNotHasKey( 'words', $sentences[1] );
	}

	public function test_a_clip_quotes_the_sentences_inside_it(): void {
		$sentences = array(
			array(
				'start' => 0.0,
				'end'   => 4.0,
				'text'  => 'Before.',
			),
			array(
				'start' => 4.0,
				'end'   => 8.0,
				'text'  => 'Inside one.',
			),
			array(
				'start' => 8.0,
				'end'   => 11.0,
				'text'  => 'Inside two.',
			),
			array(
				'start' => 11.0,
				'end'   => 20.0,
				'text'  => 'After.',
			),
		);
		$this->assertSame( 'Inside one. Inside two.', Library::words( $sentences, 5.0, 12.0 ) );
		$this->assertSame( 90.0, Widgets::seconds( '1:30' ) );
		$this->assertSame( 3723.0, Widgets::seconds( '1:02:03' ) );
		$this->assertNull( Widgets::seconds( 'soon' ) );
	}

	public function test_a_clip_without_an_end_is_not_served(): void {
		$response = $this->call(
			'widgets/clip',
			array(
				'ticket' => $this->ticket(
					'clip',
					array(
						'source' => 'transcription',
						'id'     => 'tr_1',
						'start'  => '0:10',
					)
				),
			)
		);
		$this->assertSame( 404, $response->get_status() );
		$this->assertSame( array(), $this->http->calls() );
		$this->assertSame(
			'',
			FrontWidgets::shortcode(
				'clip',
				array(
					'source' => 'transcription',
					'id'     => 'tr_1',
					'start'  => '0:10',
				)
			)
		);
	}

	public function test_summary_shows_once_vocalstack_has_written_it(): void {
		$this->http
			->on( 'GET', '/v1/transcriptions/tr_none/summary', 200, array( 'state' => 'not_requested' ) )
			->on(
				'GET',
				'/v1/transcriptions/tr_1/summary',
				200,
				array(
					'state'   => 'ready',
					'title'   => 'The server room',
					'summary' => "First part.\n\nSecond part.",
				)
			);

		$this->assertSame(
			'',
			FrontWidgets::shortcode(
				'summary',
				array(
					'source' => 'transcription',
					'id'     => 'tr_none',
				)
			)
		);

		$html = FrontWidgets::shortcode(
			'summary',
			array(
				'source' => 'transcription',
				'id'     => 'tr_1',
			)
		);
		$this->assertStringContainsString( 'The server room', $html );
		$this->assertStringContainsString( 'Second part.', $html );
		FrontWidgets::shortcode(
			'summary',
			array(
				'source' => 'transcription',
				'id'     => 'tr_1',
			)
		);
		$this->assertCount( 1, $this->sent( 'GET /v1/transcriptions/tr_1/summary' ), 'a page view does not ask VocalStack again' );
		$this->assertSame( array(), $this->sent( 'POST /v1/transcriptions/tr_1/summarize' ), 'a page view never orders a summary' );
	}

	public function test_summary_shows_its_key_points(): void {
		$this->http->on(
			'GET',
			'/v1/transcriptions/tr_kp/summary',
			200,
			array(
				'state'     => 'ready',
				'title'     => 'Budget meeting',
				'summary'   => 'They agreed on a budget.',
				'keyPoints' => array( ' The budget grows 5%. ', 'Hiring <waits> until March.', 42, '' ),
			)
		);

		$this->assertSame( array( 'The budget grows 5%.', 'Hiring <waits> until March.' ), Library::summary( 'tr_kp' )['keyPoints'], 'trimmed, strings only' );
		$html = FrontWidgets::shortcode(
			'summary',
			array(
				'source' => 'transcription',
				'id'     => 'tr_kp',
			)
		);
		$this->assertStringContainsString( 'vocalstack-summary__key-points', $html );
		$this->assertStringContainsString( 'The budget grows 5%.', $html );
		$this->assertStringContainsString( 'Hiring &lt;waits&gt; until March.', $html, 'escaped' );
	}

	public function test_a_summary_without_key_points_shows_no_list(): void {
		$this->http->on(
			'GET',
			'/v1/transcriptions/tr_short/summary',
			200,
			array(
				'state'   => 'ready',
				'summary' => 'A short one.',
			)
		);
		$this->assertSame( array(), Library::summary( 'tr_short' )['keyPoints'] );
		$this->assertStringNotContainsString(
			'key-points',
			FrontWidgets::shortcode(
				'summary',
				array(
					'source' => 'transcription',
					'id'     => 'tr_short',
				)
			)
		);
	}

	public function test_search_passes_where_the_words_are_and_the_words_no_line_holds(): void {
		$this->http->on(
			'GET',
			'/v1/search',
			200,
			array(
				'hits'        => array( array( 'matches' => array( array( 19, 25 ), array( 'x', 3 ), array( 30, 99 ) ) ) + $this->hit( '  We unplugged the server.' ) ),
				'absentWords' => array( 'zebra' ),
			)
		);

		$data = $this->call(
			'widgets/search',
			array(
				'ticket' => $this->ticket( 'search', array( 'tag' => 'published' ) ),
				'q'      => 'server zebra',
			)
		)->get_data();

		$hit = $data['hits'][0];
		$this->assertSame( 'We unplugged the server.', $hit['text'] );
		$this->assertSame( array( array( 17, 23 ) ), $hit['matches'], 'moved for the two spaces trimmed; malformed and out-of-text pairs dropped' );
		$this->assertSame( 'server', mb_substr( $hit['text'], $hit['matches'][0][0], 6 ) );
		$this->assertSame( array( 'zebra' ), $data['absentWords'] );
	}

	public function test_matches_count_utf16_units(): void {
		// An emoji is two UTF-16 units and "é" one: offsets are JavaScript string indexes.
		$text = "\u{1F600}\u{00E9}abc";
		$this->assertSame( array( array( 3, 6 ) ), Library::matches( array( array( 3, 6 ) ), $text, $text ) );
		$this->assertSame( array( array( 3, 6 ) ), Library::matches( array( array( 4, 7 ) ), ' ' . $text, $text ), 'moved for a leading space' );
		$this->assertSame( array(), Library::matches( array( array( 6, 9 ) ), $text, $text ), 'past the end of the text' );
	}

	public function test_a_download_still_being_translated_says_when_to_come_back_without_waiting(): void {
		$this->http->on(
			'GET',
			'/v1/transcriptions/tr_tp/export',
			503,
			array(
				'code'      => 'translation_pending',
				'message'   => 'The translation is not ready yet.',
				'retryable' => true,
				'data'      => array(
					'details' => array(
						'retryAfterS' => 20,
						'lang'        => 'es',
					),
				),
			),
			array( 'retry-after' => '20' )
		);
		$widget = Widgets::options(
			'download',
			array(
				'source'  => 'transcription',
				'id'      => 'tr_tp',
				'formats' => 'txt',
			)
		);

		$started = microtime( true );
		$error   = Library::file( $widget, 'txt' );
		$this->assertLessThan( 5, microtime( true ) - $started, 'nothing sleeps through the Retry-After inside the request' );
		$this->assertWPError( $error );
		$this->assertSame( 'vocalstack_translation_pending', $error->get_error_code() );
		$this->assertSame( 503, $error->get_error_data()['status'] );
		$this->assertSame( 20, $error->get_error_data()['retryAfterS'] );
		$this->assertCount( 1, $this->sent( 'GET /v1/transcriptions/tr_tp/export' ) );
	}

	public function test_search_and_playlist_render_nothing_for_visitors_without_a_tag(): void {
		$this->assertSame( '', FrontWidgets::shortcode( 'search', array() ) );
		$this->assertSame( '', FrontWidgets::shortcode( 'playlist', array() ) );
		$this->assertStringContainsString( 'data-part="form"', FrontWidgets::shortcode( 'search', array( 'tag' => 'published' ) ) );

		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$this->assertStringContainsString( 'name a tag', FrontWidgets::shortcode( 'search', array() ) );
	}

	public function test_new_transcriptions_ask_for_a_summary_unless_the_site_turns_it_off(): void {
		$this->assertTrue( Settings::transcription()['summary'] );
		$this->assertTrue( Settings::transcription()['title'] );
		$this->assertTrue( Settings::transcription()['summaryTranslations'] );
		Settings::update( array( 'summary' => false ) );
		$this->assertArrayNotHasKey( 'summary', Settings::transcription() );
		$this->assertArrayNotHasKey( 'title', Settings::transcription() );
		$this->assertArrayNotHasKey( 'summaryTranslations', Settings::transcription() );
	}

	public function test_the_pass_through_takes_the_new_reads_and_still_refuses_credentials(): void {
		foreach ( array( array( 'GET', 'tags' ), array( 'POST', 'tags/tag_1/transcriptions' ), array( 'POST', 'corrections/c_1/revert' ), array( 'GET', 'billing/usage' ), array( 'GET', 'transcriptions/lookup' ) ) as list( $method, $path ) ) {
			$this->assertTrue( Proxy::allowed( $method, $path ), "$method $path" );
		}
		foreach ( array( array( 'POST', 'connect/revoke' ), array( 'POST', 'billing/checkouts' ), array( 'GET', 'billing/payment-methods' ), array( 'GET', 'search' ) ) as list( $method, $path ) ) {
			$this->assertFalse( Proxy::allowed( $method, $path ), "$method $path" );
		}
	}

	public function test_disconnect_revokes_a_key_connect_issued_and_leaves_a_pasted_one(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		$this->http->on( 'POST', '/v1/connect/revoke', 204 );

		// A pasted key: Connect never issued it.
		$this->call( 'settings', array( 'apiKey' => '' ), 'POST' );
		$this->assertSame( '', Settings::api_key() );
		$this->assertSame( array(), $this->sent( 'POST /v1/connect/revoke' ) );

		// A key Connect issued.
		Settings::set_api_key( 'vs_key_issued' );
		$fingerprint = new \ReflectionMethod( Connect::class, 'fingerprint' );
		$fingerprint->setAccessible( true );
		update_option( Connect::ISSUED_OPTION, $fingerprint->invoke( null, 'vs_key_issued' ) );
		$this->assertTrue( Connect::issued( 'vs_key_issued' ) );

		$this->call( 'settings', array( 'apiKey' => '' ), 'POST' );
		$revoked = $this->sent( 'POST /v1/connect/revoke' );
		$this->assertCount( 1, $revoked );
		$this->assertSame( 'Bearer vs_key_issued', $revoked[0]['headers']['authorization'] ?? $revoked[0]['headers']['Authorization'] ?? '' );
		$this->assertFalse( Connect::issued( 'vs_key_issued' ) );
	}

	public function test_a_copy_of_the_site_on_another_address_cannot_revoke_the_key(): void {
		$fingerprint = new \ReflectionMethod( Connect::class, 'fingerprint' );
		$fingerprint->setAccessible( true );
		update_option( Connect::ISSUED_OPTION, $fingerprint->invoke( null, 'vs_key_issued' ) );
		$this->assertTrue( Connect::issued( 'vs_key_issued' ) );

		add_filter( 'home_url', fn() => 'https://staging.example' );
		$this->assertFalse( Connect::issued( 'vs_key_issued' ) );
		$this->assertFalse( Connect::revoke( 'vs_key_issued' ) );
		$this->assertSame( array(), $this->sent( 'POST /v1/connect/revoke' ) );
	}
}
