<?php
/**
 * The VocalStack calls the plugin makes.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Transcriber;

defined( 'ABSPATH' ) || exit;

/**
 * What the plugin needs from VocalStack. The default implementation wraps the
 * vocalstack/sdk client; tests use a fake. Every method throws TranscriberError
 * when VocalStack refuses or cannot be reached.
 */
interface Transcriber {

	/**
	 * The connected account, from `GET /v1/me`.
	 *
	 * @return array<string, mixed>
	 */
	public function account(): array;

	/**
	 * The account's plan, rates and credit, `GET /v1/billing`.
	 *
	 * @return array<string, mixed> A BillingView.
	 */
	public function billing(): array;

	/**
	 * The plans anyone can choose and what each allows, `GET /v1/billing/plans`.
	 *
	 * @return array<string, mixed> A PlanList.
	 */
	public function plans(): array;

	/**
	 * Start a transcription, `POST /v1/transcriptions`.
	 *
	 * @param Source               $source          Where the audio comes from.
	 * @param string               $name            The transcription's name in VocalStack.
	 * @param string               $idempotency_key The same key never starts two jobs.
	 * @param array<string, mixed> $settings        VocalStack's transcription settings, by their wire
	 *                                              names: `spokenLanguage` (absent to auto-detect),
	 *                                              `speakerLabels` (`off`, `auto` or `on`).
	 * @param array<string, mixed> $metadata        The transcription's metadata (`externalId`,
	 *                                              `custom`, …); empty for none.
	 * @return array{transcriptionId: string}
	 */
	public function start( Source $source, string $name, string $idempotency_key, array $settings = array(), array $metadata = array() ): array;

	/**
	 * The job's state, `GET /v1/transcriptions/{id}/job`.
	 *
	 * @param string $transcription_id The transcription.
	 * @return array{state: string, progress?: array<string, mixed>, error?: ?string, errorCode?: ?string}
	 */
	public function job( string $transcription_id ): array;

	/**
	 * Stop a job before it finishes, `POST /v1/transcriptions/{id}/stop`.
	 *
	 * @param string $transcription_id The transcription.
	 */
	public function stop( string $transcription_id ): void;

	/**
	 * The finished transcript, `GET /v1/transcriptions/{id}/transcript`.
	 *
	 * @param string $transcription_id The transcription.
	 * @return array{lang?: ?string, sentences: list<array<string, mixed>>, segments?: list<array<string, mixed>>}
	 */
	public function transcript( string $transcription_id ): array;

	/**
	 * Change a transcription's metadata, `PATCH /v1/transcriptions/{id}`: only
	 * the keys given change, null clears one.
	 *
	 * @param string               $transcription_id The transcription.
	 * @param array<string, mixed> $metadata         A MetadataPatch.
	 * @return array<string, mixed> The transcription.
	 */
	public function update_metadata( string $transcription_id, array $metadata ): array;

	/**
	 * Every tag of the workspace, `GET /v1/tags`.
	 *
	 * @return list<array{id: string, name: string}>
	 */
	public function tags(): array;

	/**
	 * Make a tag, `POST /v1/tags`.
	 *
	 * @param string $name Its name.
	 * @return array{id: string, name: string}
	 */
	public function create_tag( string $name ): array;

	/**
	 * Put a tag on transcriptions and take it off others,
	 * `POST /v1/tags/{id}/transcriptions`.
	 *
	 * @param string   $tag_id The tag.
	 * @param string[] $add    Transcriptions to tag.
	 * @param string[] $remove Transcriptions to untag.
	 */
	public function tag_transcriptions( string $tag_id, array $add, array $remove = array() ): void;
}
