<?php
/**
 * A Transcriber that answers from memory.
 *
 * @package VocalStack
 */

namespace VocalStack\WP\Tests;

use VocalStack\WP\Transcriber\Source;
use VocalStack\WP\Transcriber\Transcriber;
use VocalStack\WP\Transcriber\TranscriberError;

/**
 * Records calls; tests set `$job`, `$transcript` and `$fail` to steer it.
 */
final class FakeTranscriber implements Transcriber {

	/** @var list<array{0: string, 1: mixed}> Calls made, in order. */
	public array $calls = array();

	/** @var array<string, mixed> What job() answers. */
	public array $job = array(
		'state'    => 'queued',
		'progress' => array( 'pct' => 0 ),
	);

	/** @var array<string, mixed> What transcript() answers. */
	public array $transcript = array(
		'lang'      => 'en',
		'sentences' => array(
			array(
				'start'   => 0.0,
				'end'     => 2.0,
				'speaker' => 0,
				'text'    => 'Hello there.',
			),
			array(
				'start'   => 2.1,
				'end'     => 4.0,
				'speaker' => 0,
				'text'    => 'How are you?',
			),
			array(
				'start'   => 4.2,
				'end'     => 6.0,
				'speaker' => 1,
				'text'    => 'Fine, thanks.',
			),
		),
	);

	/** @var array<string, TranscriberError> Thrown by the next call of that name, once. */
	public array $fail_on = array();

	/** @var list<array{id: string, name: string}> The workspace's tags. */
	public array $tags = array();

	/** @var array<string, list<string>> Transcription ids by tag id. */
	public array $tagged = array();

	/** @var TranscriberError|null Thrown by the next call. */
	public ?TranscriberError $fail = null;

	/**
	 * Throw the queued failure, once.
	 */
	private function maybe_fail( string $call = '' ): void {
		if ( isset( $this->fail_on[ $call ] ) ) {
			$e = $this->fail_on[ $call ];
			unset( $this->fail_on[ $call ] );
			throw $e;
		}
		if ( $this->fail ) {
			$e          = $this->fail;
			$this->fail = null;
			throw $e;
		}
	}

	/** @var array<string, mixed> What account() answers; tests add `workspace`. */
	public array $account = array( 'organization' => array( 'name' => 'Acme' ) );

	public function account(): array {
		$this->calls[] = array( 'account', null );
		$this->maybe_fail();
		return $this->account;
	}

	/** @var array<string, mixed> What billing() answers. */
	public array $billing = array(
		'enabled'        => true,
		'balance'        => 10.0,
		'rates'          => array(
			'filePerHour'    => 0.5,
			'livePerHour'    => 1.5,
			'minimumSeconds' => 300,
		),
		'plan'           => array(
			'id'   => 'payg',
			'name' => 'Pay as you go',
			'kind' => 'prepaid',
		),
		'canStart'       => true,
		'canStartLive'   => true,
		'startBlock'     => null,
		'startBlockLive' => null,
		'inGrace'        => false,
		'topUpUrl'       => 'https://app.vocalstack.com/billing',
	);

	public function billing(): array {
		$this->calls[] = array( 'billing', null );
		$this->maybe_fail();
		return $this->billing;
	}

	/**
	 * What `GET /v1/billing/plans` answers. The numbers are the test's own:
	 * the plugin reads them, it never assumes them.
	 *
	 * @var array<string, mixed>
	 */
	public array $plans = array(
		'enabled' => true,
		'plans'   => array(
			array(
				'id'               => 'payg',
				'name'             => 'Pay as you go',
				'kind'             => 'prepaid',
				'billedExternally' => false,
				'priceMonth'       => 0,
				'priceYear'        => 0,
				'monthlyCredit'    => 0,
				'warmStart'        => 'cold',
				'rates'            => array(
					'filePerHour'    => 0.5,
					'livePerHour'    => 1.5,
					'minimumSeconds' => 300,
				),
				'limits'           => array(
					'concurrentTranscriptions' => 3,
					'createsPerHour'           => 20,
					'createsPerHourUnpaid'     => 4,
					'maxFileBytes'             => 1000000000,
					'maxTranscriptionSeconds'  => 3600,
					'retentionAudioDays'       => 14,
					'retentionVideoDays'       => 2,
					'vectorSearchesPerHour'    => 40,
					'questionsPerDay'          => 12,
				),
			),
			array(
				'id'               => 'premium',
				'name'             => 'Premium',
				'kind'             => 'subscription',
				'billedExternally' => false,
				'priceMonth'       => 30,
				'priceYear'        => 300,
				'monthlyCredit'    => 30,
				'warmStart'        => 'warm_offpeak',
				'rates'            => array(
					'filePerHour'    => 0.5,
					'livePerHour'    => 1.5,
					'minimumSeconds' => 0,
				),
				'limits'           => array(
					'concurrentTranscriptions' => 30,
					'createsPerHour'           => 200,
					'createsPerHourUnpaid'     => 200,
					'maxFileBytes'             => 4000000000,
					'maxTranscriptionSeconds'  => 14400,
					'retentionAudioDays'       => null,
					'retentionVideoDays'       => null,
					'vectorSearchesPerHour'    => null,
					'questionsPerDay'          => null,
				),
			),
			array(
				'id'               => 'enterprise',
				'name'             => 'Enterprise',
				'kind'             => 'custom',
				'billedExternally' => true,
				'priceMonth'       => 0,
				'priceYear'        => 0,
				'monthlyCredit'    => 0,
				'warmStart'        => 'warm',
				'rates'            => array(
					'filePerHour'    => 0.5,
					'livePerHour'    => 1.5,
					'minimumSeconds' => 0,
				),
				'limits'           => array(),
			),
		),
	);

	public function plans(): array {
		$this->calls[] = array( 'plans', null );
		$this->maybe_fail();
		return $this->plans;
	}

	public function start( Source $source, string $name, string $idempotency_key, array $settings = array(), array $metadata = array() ): array {
		$this->calls[] = array( 'start', compact( 'source', 'name', 'idempotency_key', 'settings', 'metadata' ) );
		$this->maybe_fail( 'start' );
		return array( 'transcriptionId' => 'tr_1' );
	}

	public function job( string $transcription_id ): array {
		$this->calls[] = array( 'job', $transcription_id );
		$this->maybe_fail();
		return $this->job;
	}

	public function stop( string $transcription_id ): void {
		$this->calls[] = array( 'stop', $transcription_id );
		$this->maybe_fail();
	}

	public function transcript( string $transcription_id ): array {
		$this->calls[] = array( 'transcript', $transcription_id );
		$this->maybe_fail();
		return $this->transcript;
	}

	public function update_metadata( string $transcription_id, array $metadata ): array {
		$this->calls[] = array( 'update_metadata', compact( 'transcription_id', 'metadata' ) );
		$this->maybe_fail( 'update_metadata' );
		return array( 'id' => $transcription_id );
	}

	public function tags(): array {
		$this->calls[] = array( 'tags', null );
		$this->maybe_fail( 'tags' );
		return $this->tags;
	}

	public function create_tag( string $name ): array {
		$this->calls[] = array( 'create_tag', $name );
		$this->maybe_fail( 'create_tag' );
		$tag          = array(
			'id'   => 'tag_' . ( count( $this->tags ) + 1 ),
			'name' => $name,
		);
		$this->tags[] = $tag;
		return $tag;
	}

	public function tag_transcriptions( string $tag_id, array $add, array $remove = array() ): void {
		$this->calls[] = array( 'tag_transcriptions', compact( 'tag_id', 'add', 'remove' ) );
		$this->maybe_fail( 'tag_transcriptions' );
		$now                     = array_values( array_diff( array_unique( array_merge( $this->tagged[ $tag_id ] ?? array(), $add ) ), $remove ) );
		$this->tagged[ $tag_id ] = $now;
	}

	/**
	 * The arguments of every call of one name.
	 *
	 * @param string $name The call.
	 * @return list<mixed>
	 */
	public function args( string $name ): array {
		return array_values( array_map( fn( $c ) => $c[1], array_filter( $this->calls, fn( $c ) => $c[0] === $name ) ) );
	}

	/**
	 * The names of the calls made.
	 *
	 * @return list<string>
	 */
	public function names(): array {
		return array_column( $this->calls, 0 );
	}
}
