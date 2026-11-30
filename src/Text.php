<?php
/**
 * Transcript text: paragraphs, timestamps, WebVTT.
 *
 * @package VocalStack
 */

namespace VocalStack\WP;

defined( 'ABSPATH' ) || exit;

/**
 * A paragraph breaks on a speaker change or a pause longer than 2.5 seconds.
 */
final class Text {

	const PAUSE = 2.5;

	/**
	 * Sentences grouped into paragraphs.
	 *
	 * @param list<array{start: float, end: float, speaker: int, text: string}> $sentences Timed sentences.
	 * @return list<list<array{start: float, end: float, speaker: int, text: string}>>
	 */
	public static function paragraphs( array $sentences ): array {
		$out  = array();
		$prev = null;
		foreach ( $sentences as $s ) {
			if ( null === $prev || $s['speaker'] !== $prev['speaker'] || $s['start'] - $prev['end'] > self::PAUSE ) {
				$out[] = array();
			}
			$out[ count( $out ) - 1 ][] = $s;
			$prev                       = $s;
		}
		return $out;
	}

	/**
	 * The plain text: sentences joined, a blank line between paragraphs.
	 *
	 * @param list<array{start: float, end: float, speaker: int, text: string}> $sentences Timed sentences.
	 */
	public static function plain( array $sentences ): string {
		return implode(
			"\n\n",
			array_map( fn( $p ) => implode( ' ', array_column( $p, 'text' ) ), self::paragraphs( $sentences ) )
		);
	}

	/**
	 * Each sentence's words with their times, for highlighting the word being
	 * spoken. VocalStack times words per segment, and a sentence can span
	 * segments (or share one), so a sentence gets the words of its segments
	 * that fall inside it. A sentence whose words don't spell its text (it was
	 * corrected, or cut differently) gets none and is highlighted as a whole.
	 *
	 * @param array<string, mixed> $transcript VocalStack's `/transcript` answer.
	 * @return array<int, list<array{0: float, 1: float, 2: string}>> Sentence id => `[start, end, text]` per word.
	 */
	public static function words( array $transcript ): array {
		$segments = array();
		foreach ( (array) ( $transcript['segments'] ?? array() ) as $segment ) {
			if ( isset( $segment['seq'] ) && ! empty( $segment['words'] ) && is_array( $segment['words'] ) ) {
				$segments[ (int) $segment['seq'] ] = $segment['words'];
			}
		}
		$out = array();
		if ( ! $segments ) {
			return $out;
		}
		$squash = static fn( string $text ): string => trim( (string) preg_replace( '/\s+/u', ' ', $text ) );
		foreach ( (array) ( $transcript['sentences'] ?? array() ) as $sentence ) {
			$start = (float) ( $sentence['start'] ?? 0 );
			$end   = (float) ( $sentence['end'] ?? 0 );
			$words = array();
			foreach ( (array) ( $sentence['seqs'] ?? array() ) as $seq ) {
				foreach ( $segments[ (int) $seq ] ?? array() as $word ) {
					$text   = trim( (string) ( $word['text'] ?? '' ) );
					$middle = ( (float) ( $word['start'] ?? 0 ) + (float) ( $word['end'] ?? 0 ) ) / 2;
					if ( '' !== $text && $middle >= $start && $middle <= $end ) {
						$words[] = array( round( (float) $word['start'], 2 ), round( (float) $word['end'], 2 ), $text );
					}
				}
			}
			if ( $words && isset( $sentence['sentenceId'] ) && $squash( implode( ' ', array_column( $words, 2 ) ) ) === $squash( (string) ( $sentence['text'] ?? '' ) ) ) {
				$out[ (int) $sentence['sentenceId'] ] = $words;
			}
		}
		return $out;
	}

	/**
	 * A time as `m:ss`, or `h:mm:ss` past an hour.
	 *
	 * @param float $seconds Seconds.
	 */
	public static function clock( float $seconds ): string {
		$s = (int) floor( $seconds );
		return $s >= 3600
			? sprintf( '%d:%02d:%02d', intdiv( $s, 3600 ), intdiv( $s % 3600, 60 ), $s % 60 )
			: sprintf( '%d:%02d', intdiv( $s, 60 ), $s % 60 );
	}

	/**
	 * The sentences as a WebVTT captions file, one cue per sentence.
	 *
	 * @param list<array{start: float, end: float, speaker: int, text: string}> $sentences Timed sentences.
	 */
	public static function vtt( array $sentences ): string {
		$stamp = static function ( float $t ): string {
			$ms = (int) round( $t * 1000 );
			return sprintf( '%02d:%02d:%02d.%03d', intdiv( $ms, 3600000 ), intdiv( $ms % 3600000, 60000 ), intdiv( $ms % 60000, 1000 ), $ms % 1000 );
		};
		$out   = "WEBVTT\n";
		foreach ( $sentences as $i => $s ) {
			// A cue's text cannot hold a blank line or "-->".
			$text = str_replace( array( "\r", "\n\n", '-->' ), array( '', "\n", '→' ), $s['text'] );
			$out .= sprintf( "\n%d\n%s --> %s\n%s\n", $i + 1, $stamp( $s['start'] ), $stamp( max( $s['end'], $s['start'] + 0.5 ) ), $text );
		}
		return $out;
	}
}
