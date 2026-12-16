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
			{ plan: cur.name, note: __( 'Free credit only', 'vocalstack' ), value: unpaid, you: true, up: false },
			{ plan: cur.name, note: __( 'After your first top-up', 'vocalstack' ), value: paid, you: false, up: false },
			next,
		];
	}
	return [ { plan: cur.name, note: '', value: paid, you: true, up: false }, next ];
}


const count = ( n ) => Number( n ).toLocaleString();

/**
 * The account's own limit against the next plan's, as one sentence each, so
 * the gap is the headline. The hourly limit leads when it is the one that
 * grows; otherwise how many run at once.
 *
 * @param {Object}      p
 * @param {string}      p.kind  'hour' or 'once'.
 * @param {number}      p.mine  The account's limit.
 * @param {number|null} p.next  The next plan's; null for no limit.
 * @param {string}      p.plan  The next plan's name.
 * @return {string[]} Two lines.
 */
function gapLines( { kind, mine, next, plan } ) {
	if ( kind === 'hour' ) {
		return [
			sprintf( /* translators: %s: how many transcriptions the account can start in an hour */ _n( 'You can start %s transcription an hour.', 'You can start %s transcriptions an hour.', mine, 'vocalstack' ), count( mine ) ),
			next === null
				? sprintf( /* translators: %s: plan name */ __( '%s has no hourly limit.', 'vocalstack' ), plan )
				: sprintf( /* translators: 1: plan name, 2: how many transcriptions that plan can start in an hour */ __( '%1$s starts %2$s.', 'vocalstack' ), plan, count( next ) ),
		];
	}
	return [
		sprintf( /* translators: %s: how many transcriptions the account can run at the same time */ _n( 'You can run %s transcription at once.', 'You can run %s transcriptions at once.', mine, 'vocalstack' ), count( mine ) ),
		next === null
			? sprintf( /* translators: %s: plan name */ __( '%s has no limit.', 'vocalstack' ), plan )
			: sprintf( /* translators: 1: plan name, 2: how many transcriptions that plan runs at the same time */ __( '%1$s runs %2$s.', 'vocalstack' ), plan, count( next ) ),
	];
}

/** Dots, `lit` of them: transcriptions running side by side. */
function Dots( { lit, unlimited } ) {
	const n = unlimited ? MAX_DOTS : Math.min( lit, MAX_DOTS );
	return (
		<span className="vs-premium__dots" aria-hidden="true">
			{ Array.from( { length: n }, ( _, i ) => (
				<i key={ i } style={ { animationDelay: `${ 120 + Math.min( i, 40 ) * 14 }ms` } } />
			) ) }
		</span>
	);
}

/** A bar as long as `value` against `most`; a sliver stays visible. */
function Bar( { value, most, delay = 0 } ) {
	const pct = value === null ? 100 : Math.max( 1, ( value / most ) * 100 );
	return (
		<span className="vs-premium__bar" aria-hidden="true">
			<i style={ { width: `${ pct }%`, animationDelay: `${ delay }ms` } } />
		</span>
	);
}

/** A row's state as a class list. */
const rowClass = ( base, r ) => [ base, r.up && 'is-up', r.you && 'is-you' ].filter( Boolean ).join( ' ' );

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
	const titleId = compact ? 'vs-premium-title-compact' : 'vs-premium-title';

	let headline;
	if ( hourFactor ) {
		headline = gapLines( { kind: 'hour', mine: yours.value, next: up.limits.createsPerHour, plan: up.name } );
	} else if ( factor ) {
		headline = gapLines( { kind: 'once', mine: atOnce[ 0 ], next: atOnce[ 1 ], plan: up.name } );
	} else {
		headline = [ sprintf( /* translators: %s: plan name */ __( 'Do more with %s', 'vocalstack' ), up.name ) ];
	}

	let price;
	// "Included", never "paid back": the monthly credit doesn't carry over to the next month.
	if ( up.monthlyCredit > 0 ) {
		price = sprintf( /* translators: 1: monthly price, 2: transcription credit included each month */ __( '%1$s a month, with %2$s of transcription credit included each month.', 'vocalstack' ), money( up.priceMonth ), money( up.monthlyCredit ) );
	} else {
		price = sprintf( /* translators: %s: monthly price */ __( '%s a month.', 'vocalstack' ), money( up.priceMonth ) );
	}

	// The rest of what changes, each only when the next plan has more, in
	// groups that belong together (sizes, what is kept, search, billing).
	const SIZE = __( 'Uploads', 'vocalstack' );
	const KEPT = __( 'Storage', 'vocalstack' );
	const SEARCH = __( 'Search and AI', 'vocalstack' );
	const BILLING = __( 'Billing', 'vocalstack' );
	const more = [
		[ SIZE, __( 'Files up to', 'vocalstack' ), cur.limits.maxFileBytes, up.limits.maxFileBytes, bytes ],
		[ SIZE, __( 'Recordings up to', 'vocalstack' ), cur.limits.maxTranscriptionSeconds, up.limits.maxTranscriptionSeconds, hours ],
		[ KEPT, __( 'Audio kept', 'vocalstack' ), cur.limits.retentionAudioDays, up.limits.retentionAudioDays, days, __( 'For good', 'vocalstack' ) ],
		[ KEPT, __( 'Video kept', 'vocalstack' ), cur.limits.retentionVideoDays, up.limits.retentionVideoDays, days, __( 'For good', 'vocalstack' ) ],
		[ SEARCH, __( 'Searches by meaning', 'vocalstack' ), cur.limits.vectorSearchesPerHour, up.limits.vectorSearchesPerHour, ( v ) => sprintf( /* translators: %d: searches */ __( '%d an hour', 'vocalstack' ), v ) ],
		[ SEARCH, __( 'AI answers', 'vocalstack' ), cur.limits.questionsPerDay, up.limits.questionsPerDay, ( v ) => sprintf( /* translators: %d: answers */ __( '%d a day', 'vocalstack' ), v ) ],
	].filter( ( [ , , a, b ] ) => a !== null && a !== undefined && ( b === null || b > a ) );
	if ( cur.minimumSeconds > up.minimumSeconds ) {
		more.push( [
			BILLING,
			__( 'Minimum charge', 'vocalstack' ),
			cur.minimumSeconds,
			up.minimumSeconds,
			( s ) => ( s ? sprintf( /* translators: %d: minutes */ _n( '%d minute', '%d minutes', Math.round( s / 60 ), 'vocalstack' ), Math.round( s / 60 ) ) : __( 'None', 'vocalstack' ) ),
		] );
	}
	const groups = [ SIZE, KEPT, SEARCH, BILLING ].map( ( name ) => [ name, more.filter( ( r ) => r[ 0 ] === name ) ] ).filter( ( [ , rows ] ) => rows.length );

	const chip = ( ratio ) => ratio && <span className="vs-premium__chip">{ sprintf( /* translators: 1: how many times more, 2: plan name */ __( '%1$s more with %2$s', 'vocalstack' ), ratio, up.name ) }</span>;
	const nowTag = <span className="vs-premium__now">{ __( 'Your limit now', 'vocalstack' ) }</span>;

	const perHour = (
		<div className="vs-premium__metric vs-premium__hour">
			<div className="vs-premium__metric-head">
				<h3>{ __( 'Transcriptions you can start in an hour', 'vocalstack' ) }</h3>
				{ chip( hourFactor ) }
			</div>
			{ hourRows.map( ( r, i ) => (
				<div key={ i } className={ rowClass( 'vs-premium__row', r ) }>
					<span className="vs-premium__plan">
						<b>{ r.plan }</b>
						{ r.note && <span>{ r.note }</span> }
						{ r.you && nowTag }
					</span>
					<Bar value={ r.value } most={ mostPerHour } delay={ i * 160 } />
					<strong>{ limitText( r.value, count ) }</strong>
				</div>
			) ) }
		</div>
	);

	const concurrent = (
		<div className="vs-premium__metric vs-premium__once">
			<div className="vs-premium__metric-head">
				<h3>{ __( 'Transcriptions running at once', 'vocalstack' ) }</h3>
				{ chip( factor ) }
			</div>
			{ [
				{ plan: cur.name, value: atOnce[ 0 ], you: true, up: false },
				{ plan: up.name, value: atOnce[ 1 ], you: false, up: true },
			].map( ( r ) => (
				<div key={ r.plan } className={ rowClass( 'vs-premium__row', r ) }>
					<span className="vs-premium__plan">
						<b>{ r.plan }</b>
					</span>
					<Dots lit={ r.value ?? MAX_DOTS } unlimited={ r.value === null } />
					<strong>{ limitText( r.value, count ) }</strong>
				</div>
			) ) }
			{ atOnce[ 1 ] > MAX_DOTS && <small>{ sprintf( /* translators: %d: dots */ __( 'One dot each, up to %d drawn.', 'vocalstack' ), MAX_DOTS ) }</small> }
		</div>
	);

	const start = faster && ! compact && (
		<div className="vs-premium__metric vs-premium__speed">
			<div className="vs-premium__metric-head">
				<h3>{ __( 'Live transcription start', 'vocalstack' ) }</h3>
			</div>
			<div className="vs-premium__row is-you">
				<span className="vs-premium__plan">
					<b>{ cur.name }</b>
				</span>
				<span className="vs-premium__start">{ START[ cur.warmStart ] ?? cur.warmStart }</span>
			</div>
			<div className="vs-premium__row is-up">
				<span className="vs-premium__plan">
					<b>{ up.name }</b>
				</span>
				<span className="vs-premium__start">
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
					</svg>
					{ START[ up.warmStart ] ?? up.warmStart }
				</span>
			</div>
			<small>{ __( 'A warm engine starts transcribing sooner than a cold one.', 'vocalstack' ) }</small>
		</div>
	);

	return (
		<section className={ `vs-premium${ compact ? ' is-compact' : '' }` } aria-labelledby={ titleId }>
			<div className="vs-premium__inner">
				<header className="vs-premium__head">
					<h2 id={ titleId }>
						{ headline.map( ( line, i ) => (
							<span key={ i }>{ line } </span>
						) ) }
					</h2>
					<p>{ price }</p>
					<div className="vs-premium__cta">
						<a className="vs-premium__button" href={ url } target="_blank" rel="noopener noreferrer">
							{ up.priceMonth > 0
								? sprintf( /* translators: 1: plan name, 2: monthly price */ __( 'Get %1$s for %2$s a month', 'vocalstack' ), up.name, money( up.priceMonth ) )
								: sprintf( /* translators: %s: plan name */ __( 'Get %s', 'vocalstack' ), up.name ) }
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M7 17 17 7M9 7h8v8" />
							</svg>
							<span className="screen-reader-text"> { __( '(opens in a new tab)', 'vocalstack' ) }</span>
						</a>
						<span className="vs-premium__aside">{ __( 'Opens your VocalStack billing page.', 'vocalstack' ) }</span>
					</div>
				</header>

				<div className="vs-premium__charts">
					{ perHour }
					<div className="vs-premium__pair">
						{ concurrent }
						{ start }
					</div>
				</div>
			</div>

			{ ! compact && more.length > 0 && (
				<div className="vs-premium__more">
					<h3>{ sprintf( /* translators: %s: plan name */ __( 'Also with %s', 'vocalstack' ), up.name ) }</h3>
					<div className="vs-premium__groups">
						{ groups.map( ( [ name, rows ] ) => (
							<div key={ name } className="vs-premium__group">
								<h4>{ name }</h4>
								<ul>
									{ rows.map( ( [ , label, a, b, format, unlimited ] ) => (
										<li key={ label }>
											<span>{ label }</span>
											<s>
												<span className="screen-reader-text">{ __( 'Now:', 'vocalstack' ) } </span>
												{ limitText( a, format, unlimited ) }
											</s>
											<b>
												<span className="screen-reader-text">{ sprintf( /* translators: %s: plan name */ __( 'With %s:', 'vocalstack' ), up.name ) } </span>
												{ limitText( b, format, unlimited ) }
											</b>
										</li>
									) ) }
								</ul>
							</div>
						) ) }
					</div>
				</div>
			) }
		</section>
	);
}
