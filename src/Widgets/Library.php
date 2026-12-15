<?php
/**
 * The read-only widgets' server side: search, playlist, summary, download, clip.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Widgets;

use VocalStack\Http\ConnectionException;
use VocalStack\VocalStack;
use VocalStack\VocalStackException;
use VocalStack\WP\Front\Transcript;
use VocalStack\WP\Front\Widgets as FrontWidgets;
use VocalStack\WP\Media;
use VocalStack\WP\Plugin;
use VocalStack\WP\Rest\AdminRoutes;
use VocalStack\WP\Rest\Routes;
use VocalStack\WP\Settings;

defined( 'ABSPATH' ) || exit;

/**
 * These widgets show what the account has already transcribed, so nothing a
 * visitor does starts a transcription. Two rules keep them safe to put on a
 * public page:
 *
 * - **A published tag is the boundary.** The site's key reads the whole
 *   workspace, so the search and playlist widgets act only inside one tag,
 *   named in the widget's signed ticket and resolved to its id here, and only
 *   when an administrator has published that tag (Settings → Widgets): whoever
 *   can write a shortcode can't publish a tag by naming it. The player a hit
 *   opens keeps checking the tag, so untagging takes a transcription down.
 * - **Answers are shared and asked for sparingly.** Every answer is cached, and
 *   each visitor gets a small number of new questions a minute, so a page
 *   can't be used to run up calls on the account.
 *
 * Routes, all checked against the widget's ticket:
 *
 * - `GET widgets/search?ticket=&q=`: lines that match, in the tag.
 * - `GET widgets/playlist?ticket=`: the tag's finished transcriptions.
 * - `GET widgets/library/player?ticket=&transcription=`: a player for one of them.
 * - `GET widgets/download?ticket=&format=`: the transcript as a file.
 * - `GET widgets/clip?ticket=`: a clip's audio address and words.
 */
final class Library {

	/** Searches by meaning this site asks VocalStack for in an hour, under the plan's own 60. */
	const VECTOR_PER_HOUR = 40;

	/** Counts up each time the caches here are flushed. */
	const GENERATION_OPTION = 'vocalstack_library_generation';

	/** The largest export kept in the cache; a bigger one is fetched each time. */
	const CACHE_BYTES = 512 * KB_IN_BYTES;

	/**
	 * Hooks.
	 */
	public static function register(): void {
		add_action( 'rest_api_init', array( self::class, 'routes' ) );
	}

	/**
	 * Register the routes.
	 */
	public static function routes(): void {
		$ticket = array(
			'ticket' => array(
				'type'     => 'string',
				'required' => true,
			),
		);
		$id     = array(
			'transcription' => array(
				'type'     => 'string',
				'required' => true,
				'pattern'  => '^[A-Za-z0-9_-]{1,64}$',
			),
		);
		$routes = array(
			'/widgets/search'         => array(
				'search',
				$ticket + array(
					'q' => array(
						'type'     => 'string',
						'required' => true,
					),
				),
			),
			'/widgets/playlist'       => array( 'playlist', $ticket ),
			'/widgets/library/player' => array( 'player', $ticket + $id ),
			'/widgets/download'       => array(
				'download',
				$ticket + array(
					'format' => array(
						'type'     => 'string',
						'required' => true,
						'enum'     => Widgets::DOWNLOAD_FORMATS,
					),
				),
			),
			'/widgets/clip'           => array( 'clip', $ticket ),
		);
		foreach ( $routes as $path => list( $method, $args ) ) {
			register_rest_route(
				Routes::NS,
				$path,
				array(
					'methods'             => 'GET',
					'callback'            => array( self::class, $method ),
					'permission_callback' => '__return_true', // Each callback checks the signed ticket.
					'args'                => $args,
				)
			);
		}
	}

	/**
	 * The widget in a ticket, when it is one of the given types.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @param string           ...$types Widget types the route serves.
	 * @return array<string, mixed>|\WP_Error
	 */
	private static function widget( \WP_REST_Request $request, string ...$types ) {
		$widget = Ticket::verify( (string) $request['ticket'] );
		if ( ! $widget || ! in_array( $widget['type'] ?? '', $types, true ) ) {
			return new \WP_Error( 'vocalstack_bad_ticket', __( 'This widget is out of date. Reload the page.', 'vocalstack' ), array( 'status' => 400 ) );
		}
		return $widget;
	}

	/**
	 * Count a visitor's request against a small allowance.
	 *
	 * @param string $bucket What is being counted.
	 * @param int    $limit  Requests allowed in the window.
	 * @param int    $window Seconds.
	 * @return bool Whether this request may go ahead.
	 */
	private static function allow( string $bucket, int $limit, int $window ): bool {
		$key  = 'vocalstack_rl_' . md5( $bucket . '|' . Policy::visitor() . '|' . (int) floor( time() / $window ) );
		$seen = (int) get_transient( $key );
		if ( $seen >= $limit ) {
			return false;
		}
		set_transient( $key, $seen + 1, $window );
		return true;
	}

	/**
	 * The answer when a visitor asks too often.
	 */
	private static function slow_down(): \WP_Error {
		return new \WP_Error( 'vocalstack_too_many', __( 'That was a lot of requests. Wait a minute and try again.', 'vocalstack' ), array( 'status' => 429 ) );
	}

	/**
	 * The answer when VocalStack can't be asked.
	 *
	 * @param string $message What to tell the visitor.
	 * @param int    $status  HTTP status.
	 */
	private static function unavailable( string $message, int $status = 502 ): \WP_Error {
		return new \WP_Error( 'vocalstack_unavailable', $message, array( 'status' => $status ) );
	}

	/**
	 * Part of every cache key here: flush() changes it, so nothing cached before is read again.
	 */
	private static function generation(): string {
		return (string) get_option( self::GENERATION_OPTION, '0' );
	}

	/**
	 * Forget what these widgets have cached. Called when an administrator
	 * changes something they show: a tag, a correction, a summary, the
	 * published tags.
	 */
	public static function flush(): void {
		update_option( self::GENERATION_OPTION, (string) ( (int) get_option( self::GENERATION_OPTION, '0' ) + 1 ), false );
	}

	/**
	 * A published tag's id, from its id or its name in any case; '' when the
	 * account has no such tag or the site has not published it.
	 *
	 * @param string $tag What the widget names.
	 */
	public static function tag_id( string $tag ): string {
		$id = self::any_tag_id( $tag );
		return '' !== $id && in_array( $id, (array) Settings::get( 'public_tags' ), true ) ? $id : '';
	}

	/**
	 * A tag's id, published or not.
	 *
	 * @param string $tag Its id or its name.
	 */
	private static function any_tag_id( string $tag ): string {
		$tag = trim( $tag );
		$vs  = Plugin::sdk();
		if ( '' === $tag || ! $vs ) {
			return '';
		}
		$cache = 'vocalstack_tags_' . self::generation();
		$tags  = get_transient( $cache );
		if ( ! is_array( $tags ) ) {
			try {
				$tags = array();
				foreach ( $vs->tags->list() as $t ) {
					$tags[ (string) ( $t['id'] ?? '' ) ] = (string) ( $t['name'] ?? '' );
				}
			} catch ( VocalStackException | ConnectionException $e ) {
				// Not asked again for a minute: a visitor can't make the site retry on every request.
				set_transient( $cache, array(), MINUTE_IN_SECONDS );
				return '';
			}
			set_transient( $cache, $tags, 5 * MINUTE_IN_SECONDS );
		}
		if ( isset( $tags[ $tag ] ) ) {
			return $tag;
		}
		foreach ( $tags as $id => $name ) {
			if ( 0 === strcasecmp( $name, $tag ) ) {
				return (string) $id;
			}
		}
		return '';
	}

	/**
	 * Whether a transcription carries a tag: what lets a search or playlist widget play it.
	 *
	 * @param VocalStack $vs               The client.
	 * @param string     $transcription_id The transcription.
	 * @param string     $tag_id           The tag's id.
	 */
	public static function tagged( VocalStack $vs, string $transcription_id, string $tag_id ): bool {
		$cache = 'vocalstack_tagged_' . md5( self::generation() . '|' . $transcription_id );
		$tags  = get_transient( $cache );
		if ( ! is_array( $tags ) ) {
			try {
				$tags = array_column( (array) ( $vs->transcriptions->get( $transcription_id )['tags'] ?? array() ), 'id' );
			} catch ( VocalStackException | ConnectionException $e ) {
				// An id that isn't one of the account's is remembered too, so guessing ids costs one call each a minute at most.
				set_transient( $cache, array(), MINUTE_IN_SECONDS );
				return false;
			}
			set_transient( $cache, $tags, 5 * MINUTE_IN_SECONDS );
		}
		return '' !== $tag_id && in_array( $tag_id, $tags, true );
	}

	/**
	 * The VocalStack transcription a widget names: its own id, or the one behind
	 * a Media Library file the visitor may see.
	 *
	 * @param array<string, mixed> $options The widget's options (`source`, `id`).
	 */
	public static function transcription_of( array $options ): string {
		$id = (string) ( $options['id'] ?? '' );
		if ( 'media' !== ( $options['source'] ?? '' ) ) {
			return preg_match( '/^[A-Za-z0-9_-]{1,64}$/', $id ) ? $id : '';
		}
		$post = (int) $id;
		if ( ! $post || ! Media::is_transcribable( $post ) || ! Transcript::is_viewable( $post ) || 'done' !== get_post_meta( $post, Media::STATE, true ) ) {
			return '';
		}
		return Media::transcription_id( $post );
	}

	/**
	 * Search the tag's transcriptions.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public static function search( \WP_REST_Request $request ) {
		$widget = self::widget( $request, 'search' );
		if ( is_wp_error( $widget ) ) {
			return $widget;
		}
		$q = trim( preg_replace( '/\s+/', ' ', sanitize_text_field( (string) $request['q'] ) ) );
		if ( mb_strlen( $q ) < 2 || mb_strlen( $q ) > 120 ) {
			return new \WP_Error( 'vocalstack_bad_query', __( 'Search for two or more characters.', 'vocalstack' ), array( 'status' => 400 ) );
		}
		$vs  = Plugin::sdk();
		$tag = self::tag_id( (string) ( $widget['tag'] ?? '' ) );
		if ( ! $vs || '' === $tag ) {
			return self::unavailable( __( 'This search is not set up yet.', 'vocalstack' ), 503 );
		}
		$limit   = min( 20, max( 1, (int) ( $widget['limit'] ?? 0 ) ? (int) $widget['limit'] : 10 ) );
		$meaning = ! empty( $widget['meaning'] );
		$cache   = 'vocalstack_search_' . md5( self::generation() . '|' . $tag . '|' . ( $meaning ? 'm' : 'w' ) . '|' . $limit . '|' . mb_strtolower( $q ) );
		$data    = get_transient( $cache );
		if ( ! is_array( $data ) ) {
			if ( ! self::allow( 'search', 20, MINUTE_IN_SECONDS ) ) {
				return self::slow_down();
			}
			try {
				$words  = $vs->search->query( $q, limit: $limit, tag: $tag );
				$hits   = self::hits( (array) ( $words['hits'] ?? array() ) );
				$absent = array_values( array_filter( array_map( fn( $w ) => is_string( $w ) ? trim( $w ) : '', (array) ( $words['absentWords'] ?? array() ) ) ) );
				if ( $meaning && count( $hits ) < $limit && self::vector_budget() ) {
					// By meaning as well: lines that say it in other words, after the ones that say it in these.
					try {
						$hits = self::merge( $hits, self::hits( (array) ( $vs->search->vector( $q, tag: $tag )['hits'] ?? array() ) ), $limit );
					} catch ( VocalStackException $e ) {
						// The plan's hourly allowance ran out, or vector search is off: the word matches stand.
						unset( $e );
					}
				}
			} catch ( VocalStackException | ConnectionException $e ) {
				return self::unavailable( __( 'The search is not available right now. Try again later.', 'vocalstack' ) );
			}
			// `absentWords`: the words of the search no line holds, so the widget can say so.
			$data = array(
				'hits'        => $hits,
				'absentWords' => $absent,
			);
			set_transient( $cache, $data, 10 * MINUTE_IN_SECONDS );
		}
		return new \WP_REST_Response( $data );
	}

	/**
	 * Whether the site may ask for one more search by meaning this hour, counting it.
	 */
	private static function vector_budget(): bool {
		$key  = 'vocalstack_vector_' . gmdate( 'YmdH' );
		$used = (int) get_transient( $key );
		/**
		 * Filters how many searches by meaning the site asks VocalStack for in an hour.
		 *
		 * @param int $limit 40 by default; pay-as-you-go accounts get 60 an hour in all.
		 */
		if ( $used >= (int) apply_filters( 'vocalstack_vector_searches_per_hour', self::VECTOR_PER_HOUR ) ) {
			return false;
		}
		set_transient( $key, $used + 1, HOUR_IN_SECONDS );
		return true;
	}

	/**
	 * VocalStack's hits as the widget shows them.
	 *
	 * @param array<int, array<string, mixed>> $hits From `search.query` or `search.vector`.
	 * @return list<array<string, mixed>>
	 */
	private static function hits( array $hits ): array {
		$out = array();
		foreach ( $hits as $h ) {
			$id   = (string) ( $h['transcriptionId'] ?? '' );
			$raw  = (string) ( $h['text'] ?? $h['passage']['text'] ?? '' );
			$text = trim( $raw );
			if ( '' === $id || '' === $text ) {
				continue;
			}
			$out[] = array(
				'transcription' => $id,
				'title'         => (string) ( $h['linkName'] ?? '' ),
				'start'         => round( (float) ( $h['mediaStart'] ?? $h['passage']['mediaStart'] ?? 0 ), 2 ),
				'text'          => $text,
				'sentence'      => (int) ( $h['sentenceId'] ?? -1 ),
				'matches'       => self::matches( (array) ( $h['matches'] ?? array() ), $raw, $text ),
			);
		}
		return $out;
	}

	/**
	 * Where the search's words are in a hit's text: VocalStack's `[start, end)`
	 * pairs in UTF-16 code units, moved for the whitespace trimmed off the text's
	 * start and kept inside it.
	 *
	 * @param array<int, mixed> $matches The hit's `matches`.
	 * @param string            $raw     The text as VocalStack sent it.
	 * @param string            $text    The text as the widget shows it (trimmed).
	 * @return list<array{0: int, 1: int}>
	 */
	public static function matches( array $matches, string $raw, string $text ): array {
		$units = static fn( string $s ): int => intdiv( strlen( (string) mb_convert_encoding( $s, 'UTF-16LE', 'UTF-8' ) ), 2 );
		$lead  = $units( substr( $raw, 0, strlen( $raw ) - strlen( ltrim( $raw ) ) ) );
		$len   = $units( $text );
		$out   = array();
		foreach ( $matches as $m ) {
			if ( ! is_array( $m ) || ! isset( $m[0], $m[1] ) || ! is_numeric( $m[0] ) || ! is_numeric( $m[1] ) ) {
				continue;
			}
			$start = max( 0, (int) $m[0] - $lead );
			$end   = min( $len, (int) $m[1] - $lead );
			if ( $end > $start ) {
				$out[] = array( $start, $end );
			}
		}
		return $out;
	}

	/**
	 * Word matches, then the meaning matches that aren't the same line.
	 *
	 * @param list<array<string, mixed>> $first  Kept in order.
	 * @param list<array<string, mixed>> $second Added after.
	 * @param int                        $limit  At most this many.
	 * @return list<array<string, mixed>>
	 */
	private static function merge( array $first, array $second, int $limit ): array {
		$seen = array();
		foreach ( $first as $h ) {
			$seen[ $h['transcription'] . '|' . $h['sentence'] ] = true;
		}
		foreach ( $second as $h ) {
			if ( ! isset( $seen[ $h['transcription'] . '|' . $h['sentence'] ] ) ) {
				$first[] = $h;
			}
		}
		return array_slice( $first, 0, $limit );
	}

	/**
	 * The tag's finished transcriptions, newest first.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public static function playlist( \WP_REST_Request $request ) {
		$widget = self::widget( $request, 'playlist' );
		if ( is_wp_error( $widget ) ) {
			return $widget;
		}
		$vs  = Plugin::sdk();
		$tag = self::tag_id( (string) ( $widget['tag'] ?? '' ) );
		if ( ! $vs || '' === $tag ) {
			return self::unavailable( __( 'This playlist is not set up yet.', 'vocalstack' ), 503 );
		}
		$limit = min( 50, (int) ( $widget['limit'] ?? 0 ) ? (int) $widget['limit'] : 20 );
		$cache = 'vocalstack_playlist_' . md5( self::generation() . '|' . $tag . '|' . $limit );
		$items = get_transient( $cache );
		if ( ! is_array( $items ) ) {
			if ( ! self::allow( 'playlist', 20, MINUTE_IN_SECONDS ) ) {
				return self::slow_down();
			}
			try {
				$page = $vs->transcriptions->listPage( limit: $limit, tag: $tag );
			} catch ( VocalStackException | ConnectionException $e ) {
				return self::unavailable( __( 'The playlist could not load. Try again later.', 'vocalstack' ) );
			}
			$items = array();
			foreach ( (array) ( $page['transcriptions'] ?? array() ) as $t ) {
				$live = ! empty( $t['live'] );
				// Only what can be played from start to end: a finished job, or a live transcription that has ended.
				if ( $live ? 'finalized' !== ( $t['state'] ?? '' ) : 'done' !== ( $t['job']['state'] ?? '' ) ) {
					continue;
				}
				$job     = (array) ( $t['job'] ?? array() );
				$length  = $live ? (float) ( $t['durationS'] ?? 0 ) : max( 0, (float) ( $job['crop']['endS'] ?? $job['source']['durationS'] ?? 0 ) - (float) ( $job['crop']['startS'] ?? 0 ) );
				$title   = $live ? trim( (string) ( $t['title'] ?? '' ) ) : '';
				$items[] = array(
					'id'       => (string) $t['id'],
					'title'    => '' !== $title ? $title : (string) ( $t['name'] ?? '' ),
					'duration' => round( $length ),
					'date'     => (string) ( $t['startedAt'] ?? $t['createdAt'] ?? '' ),
				);
			}
			set_transient( $cache, $items, 5 * MINUTE_IN_SECONDS );
		}
		return new \WP_REST_Response( array( 'items' => $items ) );
	}

	/**
	 * A player for one of the tag's transcriptions, as HTML the page's player script takes over.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public static function player( \WP_REST_Request $request ) {
		$widget = self::widget( $request, 'search', 'playlist' );
		if ( is_wp_error( $widget ) ) {
			return $widget;
		}
		$vs  = Plugin::sdk();
		$id  = (string) $request['transcription'];
		$tag = self::tag_id( (string) ( $widget['tag'] ?? '' ) );
		if ( ! self::allow( 'player', 30, MINUTE_IN_SECONDS ) ) {
			return self::slow_down();
		}
		if ( ! $vs || '' === $tag || ! self::tagged( $vs, $id, $tag ) ) {
			return new \WP_Error( 'vocalstack_not_published', __( 'This transcription is not available here.', 'vocalstack' ), array( 'status' => 404 ) );
		}
		$html = FrontWidgets::render(
			'player',
			array(
				'source'     => 'transcription',
				'id'         => $id,
				// Signed into the player's ticket: it plays only while the transcription carries the tag.
				'tag'        => $tag,
				'video'      => $widget['video'] ?? true,
				'transcript' => $widget['transcript'] ?? true,
				'timestamps' => $widget['timestamps'] ?? true,
				'speakers'   => $widget['speakers'] ?? true,
			),
			'class="vocalstack-widget vocalstack-player"'
		);
		return new \WP_REST_Response( array( 'html' => $html ) );
	}

	/**
	 * A transcript as a file: its media type, name and bytes.
	 *
	 * @param array<string, mixed> $widget The download widget's options.
	 * @param string               $format One of Widgets::DOWNLOAD_FORMATS.
	 * @return array{type: string, name: string, body: string}|\WP_Error
	 */
	public static function file( array $widget, string $format ) {
		$vs  = Plugin::sdk();
		$tid = self::transcription_of( $widget );
		if ( ! $vs || '' === $tid || ! in_array( $format, Widgets::download_formats( (string) ( $widget['formats'] ?? '' ) ), true ) ) {
			return new \WP_Error( 'vocalstack_not_available', __( 'This download is not available.', 'vocalstack' ), array( 'status' => 404 ) );
		}
		$cache = 'vocalstack_dl_' . md5( self::generation() . '|' . $tid . '|' . $format );
		$body  = get_transient( $cache );
		if ( ! is_string( $body ) || '' === $body ) {
			if ( ! self::allow( 'download', 10, 10 * MINUTE_IN_SECONDS ) ) {
				return self::slow_down();
			}
			try {
				$body = $vs->transcriptions->export( $tid, $format );
			} catch ( VocalStackException $e ) {
				if ( 'translation_pending' === $e->errorCode() ) {
					// VocalStack is still translating (it goes on by itself): say when to come back, never wait here.
					$after = (int) ceil( (float) ( $e->retryAfter() ?? ( is_array( $e->details ) && is_numeric( $e->details['retryAfterS'] ?? null ) ? $e->details['retryAfterS'] : 30 ) ) );
					return new \WP_Error(
						'vocalstack_translation_pending',
						__( 'The translation is being made. Try again in a moment.', 'vocalstack' ),
						array(
							'status'      => 503,
							'retryAfterS' => max( 1, min( 300, $after ) ),
						)
					);
				}
				return self::unavailable( __( 'This download is not available right now. Try again later.', 'vocalstack' ) );
			} catch ( ConnectionException $e ) {
				return self::unavailable( __( 'This download is not available right now. Try again later.', 'vocalstack' ) );
			}
			if ( strlen( $body ) <= self::CACHE_BYTES ) {
				// Base64: a PDF's bytes don't survive every object cache or database charset as they are.
				set_transient( $cache, 'b64:' . base64_encode( $body ), 6 * HOUR_IN_SECONDS ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- Storing binary.
			}
		} elseif ( str_starts_with( $body, 'b64:' ) ) {
			$body = (string) base64_decode( substr( $body, 4 ), true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- Reading back what was stored above.
		}
		$name = 'media' === ( $widget['source'] ?? '' ) ? get_the_title( (int) $widget['id'] ) : (string) ( $widget['title'] ?? '' );
		$name = sanitize_file_name( '' !== trim( $name ) ? $name : 'transcript' );
		return array(
			'type' => AdminRoutes::EXPORT_TYPES[ $format ],
			'name' => ( '' !== $name ? $name : 'transcript' ) . '.' . $format,
			'body' => $body,
		);
	}

	/**
	 * Send a transcript as a file download.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @return \WP_Error|void
	 */
	public static function download( \WP_REST_Request $request ) {
		$widget = self::widget( $request, 'download' );
		if ( is_wp_error( $widget ) ) {
			return $widget;
		}
		$file = self::file( $widget, (string) $request['format'] );
		if ( is_wp_error( $file ) ) {
			return $file;
		}
		header( 'Content-Type: ' . $file['type'] . ( str_starts_with( $file['type'], 'text/' ) ? '; charset=utf-8' : '' ) );
		header( 'Content-Disposition: attachment; filename="' . $file['name'] . '"' );
		header( 'Content-Length: ' . strlen( $file['body'] ) );
		header( 'Cache-Control: public, max-age=3600' );
		header( 'X-Robots-Tag: noindex' );
		echo $file['body']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- A file download.
		exit;
	}

	/**
	 * A transcription's title and summary once VocalStack has written them, else null.
	 * While there is none it is asked for again every two minutes at most; a ready one is kept half a day.
	 * Key points (VocalStack writes 3 to 7 for a recording over five minutes) come with it.
	 *
	 * @param string $transcription_id The transcription.
	 * @return array{title: string, paragraphs: list<string>, keyPoints: list<string>}|null
	 */
	public static function summary( string $transcription_id ): ?array {
		$vs = Plugin::sdk();
		if ( ! $vs || '' === $transcription_id ) {
			return null;
		}
		// `summary2`: entries cached before key points were kept lack them.
		$cache = 'vocalstack_summary2_' . md5( self::generation() . '|' . $transcription_id );
		$hit   = get_transient( $cache );
		if ( ! is_array( $hit ) ) {
			try {
				$answer = $vs->transcriptions->summary( $transcription_id );
			} catch ( VocalStackException | ConnectionException $e ) {
				$answer = array();
			}
			$ready = 'ready' === ( $answer['state'] ?? '' ) && '' !== trim( (string) ( $answer['summary'] ?? '' ) );
			$hit   = $ready ? array(
				'title'      => trim( (string) ( $answer['title'] ?? '' ) ),
				'paragraphs' => array_values( array_filter( array_map( 'trim', (array) preg_split( '/\n{2,}/', (string) $answer['summary'] ) ) ) ),
				'keyPoints'  => array_values( array_filter( array_map( fn( $p ) => is_string( $p ) ? trim( $p ) : '', (array) ( $answer['keyPoints'] ?? array() ) ) ) ),
			) : array( 'pending' => true );
			set_transient( $cache, $hit, $ready ? 12 * HOUR_IN_SECONDS : 2 * MINUTE_IN_SECONDS );
		}
		return isset( $hit['paragraphs'] ) ? $hit + array( 'keyPoints' => array() ) : null;
	}

	/**
	 * The sentences that fall in a stretch, joined.
	 *
	 * @param array<int, array<string, mixed>> $sentences Each with `start`, `end`, `text`.
	 * @param float                            $start     Seconds.
	 * @param float|null                       $end       Seconds, or null for the rest.
	 */
	public static function words( array $sentences, float $start, ?float $end ): string {
		$out = array();
		foreach ( $sentences as $s ) {
			// A sentence belongs to the clip when its middle does: an edge that cuts a sentence doesn't drag it in.
			$middle = ( (float) $s['start'] + (float) $s['end'] ) / 2;
			if ( $middle >= $start && ( null === $end || $middle <= $end ) ) {
				$out[] = trim( (string) $s['text'] );
			}
		}
		return implode( ' ', $out );
	}

	/**
	 * A clip of a VocalStack transcription: where its audio plays from and what is said in it.
	 *
	 * @param \WP_REST_Request $request The request.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public static function clip( \WP_REST_Request $request ) {
		$widget = self::widget( $request, 'clip' );
		if ( is_wp_error( $widget ) ) {
			return $widget;
		}
		$vs = Plugin::sdk();
		$id = (string) ( $widget['id'] ?? '' );
		if ( ! $vs || 'transcription' !== ( $widget['source'] ?? '' ) || ! preg_match( '/^[A-Za-z0-9_-]{1,64}$/', $id ) ) {
			return new \WP_Error( 'vocalstack_not_available', __( 'This clip is not available.', 'vocalstack' ), array( 'status' => 404 ) );
		}
		$start = Widgets::seconds( (string) ( $widget['start'] ?? '' ) ) ?? 0.0;
		$end   = Widgets::seconds( (string) ( $widget['end'] ?? '' ) );
		if ( null === $end || $end <= $start ) {
			return new \WP_Error( 'vocalstack_not_available', __( 'This clip is not available.', 'vocalstack' ), array( 'status' => 404 ) );
		}
		if ( ! self::allow( 'clip', 30, MINUTE_IN_SECONDS ) ) {
			return self::slow_down();
		}
		try {
			$data = PlayerRoutes::transcription( $vs, $id );
		} catch ( VocalStackException | ConnectionException $e ) {
			return self::unavailable( __( 'This clip is not available right now.', 'vocalstack' ) );
		}
		$response = new \WP_REST_Response(
			array(
				'audioUrl' => $data['audioUrl'],
				'title'    => $data['title'],
				'text'     => self::words( (array) $data['sentences'], $start, $end ),
			)
		);
		// The audio address carries a token that expires.
		$response->header( 'Cache-Control', 'private, max-age=60' );
		return $response;
	}
}
