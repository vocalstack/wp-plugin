/**
 * What the next plan up gives, next to the account's own: drawn, not listed.
 * Shown on the plugin's own screens to accounts that have a plan to move up
 * to. Every name and number comes from VocalStack (`plans/offer`), so a plan
 * change there shows here as is.
 */
import apiFetch from '@wordpress/api-fetch';
import { useEffect, useState } from '@wordpress/element';
import { __, _n, sprintf } from '@wordpress/i18n';

// One request per page load, shared by every screen that shows the offer.
let request = null;
const loadOffer = () => {
	request = request ?? apiFetch( { path: '/vocalstack/v1/plans/offer' } ).catch( () => null );
	return request;
};

/** The most dots drawn for "at once": more than this reads the same, and is labelled. */
const MAX_DOTS = 60;

const money = ( n ) => `$${ Number( n ).toLocaleString( undefined, { minimumFractionDigits: Number.isInteger( n ) ? 0 : 2, maximumFractionDigits: 2 } ) }`;

/**
 * A size as people read it: a limit set in binary units (2 GiB) reads "2 GB", not "2.1 GB".
 *
 * @param {number} n Bytes.
 */
export function bytes( n ) {
	const units = [ 'B', 'KB', 'MB', 'GB', 'TB' ];
	const base = n % 1024 === 0 && n >= 1024 ? 1024 : 1000;
	let i = 0;
	let v = n;
	while ( v >= base && i < units.length - 1 ) {
		v /= base;
		i++;
	}
	return `${ Math.round( v * 10 ) / 10 } ${ units[ i ] }`;
}

const hours = ( s ) => sprintf( /* translators: %s: hours */ _n( '%s hour', '%s hours', s / 3600, 'vocalstack' ), ( Math.round( ( s / 3600 ) * 10 ) / 10 ).toLocaleString() );
const days = ( d ) => sprintf( /* translators: %d: days */ _n( '%d day', '%d days', d, 'vocalstack' ), d );

/** A limit in words; null is no limit. */
const limitText = ( value, format, unlimited = __( 'Unlimited', 'vocalstack' ) ) => ( value === null || value === undefined ? unlimited : format( value ) );

const START = {
	cold: __( 'Cold start', 'vocalstack' ),
	warm_offpeak: __( 'Warm start off-peak', 'vocalstack' ),
	warm: __( 'Always warm', 'vocalstack' ),
};
const startRank = ( w ) => [ 'cold', 'warm_offpeak', 'warm' ].indexOf( w );

/**
 * "10×", or '' when the next plan has no more of it.
 *
 * @param {number|null} current The account's limit.
 * @param {number|null} next    The next plan's; null for no limit.
 */
export function times( current, next ) {
	if ( ! current ) return '';
	if ( next === null ) return '∞';
	const r = next / current;
	return r > 1 ? `${ Math.round( r * 10 ) / 10 }×` : '';
}

/**
 * The "new transcriptions per hour" rows. An account that has never paid
 * (only its sign-up credit) may have a lower hourly limit until it first tops
 * up: then it sees that limit, the one after a top-up, and the next plan's.
 * Every number is VocalStack's.
 *
 * @param {Object} offer The `plans/offer` answer.
 * @return {Array<{plan: string, note: string, value: number|null, you: boolean, up: boolean}>} The rows, the account's own marked `you`.
 */
export function perHourRows( offer ) {
	const { current: cur, upgrade: up } = offer;
	const paid = cur.limits.createsPerHour;
	const unpaid = cur.limits.createsPerHourUnpaid;
	const next = { plan: up.name, note: '', value: up.limits.createsPerHour, you: false, up: true };
	if ( offer.hasPaid === false && unpaid !== null && unpaid !== undefined && ( paid === null || unpaid < paid ) ) {
		return [
			{ plan: cur.name, note: __( 'Free credit only (now)', 'vocalstack' ), value: unpaid, you: true, up: false },
			{ plan: cur.name, note: __( 'After your first top-up', 'vocalstack' ), value: paid, you: false, up: false },
			next,
		];
	}
	return [ { plan: cur.name, note: '', value: paid, you: true, up: false }, next ];
}

/** Dots, `lit` of them on: transcriptions running side by side. */
function Dots( { lit, unlimited } ) {
	const n = unlimited ? MAX_DOTS : Math.min( lit, MAX_DOTS );
	return (
		<span className="vs-premium__dots" aria-hidden="true">
			{ Array.from( { length: n }, ( _, i ) => (
				<i key={ i } style={ { animationDelay: `${ Math.min( i, 40 ) * 18 }ms` } } />
			) ) }
		</span>
	);
}

/** A bar as long as `value` against `most`. */
function Bar( { value, most } ) {
	const pct = value === null ? 100 : Math.max( 4, Math.round( ( value / most ) * 100 ) );
	return (
		<span className="vs-premium__bar" aria-hidden="true">
			<i style={ { width: `${ pct }%` } } />
		</span>
	);
}

/**
 * @param {Object}  props
 * @param {boolean} props.compact Only the headline, the two graphics and the button.
 */
export default function PremiumOffer( { compact = false } ) {
	const [ offer, setOffer ] = useState( undefined );
	useEffect( () => {
		let gone = false;
		loadOffer().then( ( o ) => ! gone && setOffer( o ) );
		return () => {
			gone = true;
		};
	}, [] );
	if ( ! offer?.upgrade || ! offer?.current ) return null;

	const { current: cur, upgrade: up, url } = offer;
	const atOnce = [ cur.limits.concurrentTranscriptions, up.limits.concurrentTranscriptions ];
	const hourRows = perHourRows( offer );
	const yours = hourRows.find( ( r ) => r.you );
	const hourFactor = times( yours.value, up.limits.createsPerHour );
	const factor = times( atOnce[ 0 ], atOnce[ 1 ] );
	const mostPerHour = Math.max( ...hourRows.map( ( r ) => r.value ).filter( ( v ) => v !== null ), 1 );
	const faster = startRank( up.warmStart ) > startRank( cur.warmStart );

	const headline = factor
		? sprintf( /* translators: 1: how many times more, 2: plan name */ __( 'Transcribe %1$s more at once with %2$s', 'vocalstack' ), factor, up.name )
		: sprintf( /* translators: %s: plan name */ __( 'Do more with %s', 'vocalstack' ), up.name );
	const price =
		up.monthlyCredit > 0
			? sprintf( /* translators: 1: price, 2: credit */ __( '%1$s a month, with %2$s of transcription credit included every month.', 'vocalstack' ), money( up.priceMonth ), money( up.monthlyCredit ) )
			: sprintf( /* translators: %s: price */ __( '%s a month.', 'vocalstack' ), money( up.priceMonth ) );

	// The rest of what changes, each only when the next plan has more.
	const more = [
		[ __( 'Files up to', 'vocalstack' ), cur.limits.maxFileBytes, up.limits.maxFileBytes, bytes ],
		[ __( 'Recordings up to', 'vocalstack' ), cur.limits.maxTranscriptionSeconds, up.limits.maxTranscriptionSeconds, hours ],
		[ __( 'Audio kept', 'vocalstack' ), cur.limits.retentionAudioDays, up.limits.retentionAudioDays, days, __( 'For good', 'vocalstack' ) ],
		[ __( 'Video kept', 'vocalstack' ), cur.limits.retentionVideoDays, up.limits.retentionVideoDays, days, __( 'For good', 'vocalstack' ) ],
		[ __( 'Searches by meaning', 'vocalstack' ), cur.limits.vectorSearchesPerHour, up.limits.vectorSearchesPerHour, ( v ) => sprintf( /* translators: %d: searches */ __( '%d an hour', 'vocalstack' ), v ) ],
		[ __( 'AI answers', 'vocalstack' ), cur.limits.questionsPerDay, up.limits.questionsPerDay, ( v ) => sprintf( /* translators: %d: answers */ __( '%d a day', 'vocalstack' ), v ) ],
	].filter( ( [ , a, b ] ) => a !== null && a !== undefined && ( b === null || b > a ) );
	if ( cur.minimumSeconds > up.minimumSeconds ) {
		more.push( [
			__( 'Minimum charge', 'vocalstack' ),
			cur.minimumSeconds,
			up.minimumSeconds,
			( s ) => ( s ? sprintf( /* translators: %d: minutes */ _n( '%d minute', '%d minutes', Math.round( s / 60 ), 'vocalstack' ), Math.round( s / 60 ) ) : __( 'None', 'vocalstack' ) ),
		] );
	}

	return (
		<section className={ `vs-premium${ compact ? ' is-compact' : '' }` } aria-labelledby="vs-premium-title">
			<div className="vs-premium__glow" aria-hidden="true" />
			<header className="vs-premium__head">
				<span className="vs-premium__eyebrow">{ sprintf( /* translators: %s: plan name */ __( 'You are on %s', 'vocalstack' ), cur.name ) }</span>
				<h2 id="vs-premium-title">{ headline }</h2>
				<p>{ price }</p>
			</header>

			<div className="vs-premium__compare">
				<div className="vs-premium__metric">
					<h3>{ __( 'Transcriptions at once', 'vocalstack' ) }</h3>
					<div className="vs-premium__row">
						<span className="vs-premium__plan">{ cur.name }</span>
						<Dots lit={ atOnce[ 0 ] ?? MAX_DOTS } unlimited={ atOnce[ 0 ] === null } />
						<strong>{ limitText( atOnce[ 0 ], String ) }</strong>
					</div>
					<div className="vs-premium__row is-up">
						<span className="vs-premium__plan">{ up.name }</span>
						<Dots lit={ atOnce[ 1 ] ?? MAX_DOTS } unlimited={ atOnce[ 1 ] === null } />
						<strong>{ limitText( atOnce[ 1 ], String ) }</strong>
					</div>
					{ atOnce[ 1 ] > MAX_DOTS && <small>{ sprintf( /* translators: %d: dots */ __( 'One dot each, up to %d drawn.', 'vocalstack' ), MAX_DOTS ) }</small> }
				</div>

				<div className="vs-premium__metric">
					<h3>
						{ __( 'New transcriptions per hour', 'vocalstack' ) }
						{ hourFactor && <span className="vs-premium__chip">{ sprintf( /* translators: 1: how many times more, 2: plan name */ __( '%1$s more with %2$s', 'vocalstack' ), hourFactor, up.name ) }</span> }
					</h3>
					{ hourRows.map( ( r, i ) => (
						<div key={ i } className={ [ 'vs-premium__row', r.up && 'is-up', r.you && 'is-you' ].filter( Boolean ).join( ' ' ) }>
							<span className="vs-premium__plan">
								{ r.plan }
								{ r.note && <em>{ r.note }</em> }
							</span>
							<Bar value={ r.value } most={ mostPerHour } />
							<strong>{ limitText( r.value, String ) }</strong>
						</div>
					) ) }
				</div>

				{ faster && ! compact && (
					<div className="vs-premium__metric vs-premium__speed">
						<h3>{ __( 'Live transcriptions start', 'vocalstack' ) }</h3>
						<div className="vs-premium__speeds">
							<span>
								<span className="vs-premium__plan">{ cur.name }</span>
								{ START[ cur.warmStart ] ?? cur.warmStart }
							</span>
							<span className="is-up">
								<svg viewBox="0 0 24 24" aria-hidden="true">
									<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
								</svg>
								<span className="vs-premium__plan">{ up.name }</span>
								{ START[ up.warmStart ] ?? up.warmStart }
							</span>
						</div>
						<small>{ __( 'A warm engine starts transcribing sooner than a cold one.', 'vocalstack' ) }</small>
					</div>
				) }
			</div>

			{ ! compact && more.length > 0 && (
				<ul className="vs-premium__more">
					{ more.map( ( [ label, a, b, format, unlimited ] ) => (
						<li key={ label }>
							<span>{ label }</span>
							<s>{ limitText( a, format, unlimited ) }</s>
							<b>{ limitText( b, format, unlimited ) }</b>
						</li>
					) ) }
				</ul>
			) }

			<footer className="vs-premium__cta">
				<a className="vs-premium__button" href={ url } target="_blank" rel="noopener noreferrer">
					{ sprintf( /* translators: %s: plan name */ __( 'Upgrade to %s', 'vocalstack' ), up.name ) }
					<span aria-hidden="true">→</span>
					<span className="screen-reader-text">{ __( '(opens in a new tab)', 'vocalstack' ) }</span>
				</a>
			</footer>
		</section>
	);
}
