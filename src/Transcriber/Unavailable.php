<?php
/**
 * Stand-in until the SDK adapter exists.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Transcriber;

defined( 'ABSPATH' ) || exit;

/**
 * Refuses every call. Replaced by the vocalstack/sdk adapter.
 */
final class Unavailable implements Transcriber {

	/**
	 * The refusal every method throws.
	 */
	private function refuse(): TranscriberError {
		return new TranscriberError( __( 'The VocalStack client is not installed yet.', 'vocalstack' ), 'client_unavailable' );
	}

	/**
	 * Refuses.
	 *
	 * @throws TranscriberError Always.
	 */
	public function account(): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @throws TranscriberError Always.
	 */
	public function billing(): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @throws TranscriberError Always.
	 */
	public function plans(): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param Source               $source          Unused.
	 * @param string               $name            Unused.
	 * @param string               $idempotency_key Unused.
	 * @param array<string, mixed> $settings        Unused.
	 * @param array<string, mixed> $metadata        Unused.
	 * @throws TranscriberError Always.
	 */
	public function start( Source $source, string $name, string $idempotency_key, array $settings = array(), array $metadata = array() ): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param string $transcription_id Unused.
	 * @throws TranscriberError Always.
	 */
	public function job( string $transcription_id ): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param string $transcription_id Unused.
	 * @throws TranscriberError Always.
	 */
	public function stop( string $transcription_id ): void {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param string $transcription_id Unused.
	 * @throws TranscriberError Always.
	 */
	public function transcript( string $transcription_id ): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param string               $transcription_id Unused.
	 * @param array<string, mixed> $metadata         Unused.
	 * @throws TranscriberError Always.
	 */
	public function update_metadata( string $transcription_id, array $metadata ): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @throws TranscriberError Always.
	 */
	public function tags(): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param string $name Unused.
	 * @throws TranscriberError Always.
	 */
	public function create_tag( string $name ): array {
		throw $this->refuse();
	}

	/**
	 * Refuses.
	 *
	 * @param string   $tag_id Unused.
	 * @param string[] $add    Unused.
	 * @param string[] $remove Unused.
	 * @throws TranscriberError Always.
	 */
	public function tag_transcriptions( string $tag_id, array $add, array $remove = array() ): void {
		throw $this->refuse();
	}
}
