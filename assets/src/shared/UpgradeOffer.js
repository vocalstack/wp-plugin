/**
 * The plan VocalStack offers with a refusal: a plan limit reached (file size,
 * length, transcriptions at once or an hour) or credit run out. Errors from
 * the admin pass-through carry it as VocalStack sent it; the plugin's own
 * routes pass it on to users who manage VocalStack.
 */
import { Button } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import { span } from '../widgets/shared/live-limits';

/**
 * The plan VocalStack offered with a refusal (a plan limit, or credit), as
 * `{ plan, name, limit, monthlyCredit, url, metric, planName }`; null for none.
 *
 * @param {Object|Error} error The rejection.
 */
export function upgradeOf( error ) {
	const details = error?.data?.details;
	const upgrade = details?.upgrade;
	if ( ! upgrade || typeof upgrade.url !== 'string' || ! /^https:\/\//.test( upgrade.url ) ) return null;
	return { ...upgrade, metric: details.metric ?? error?.code ?? '', planName: details.planName ?? '' };
}

/** A file size: 2 GB, 500 MB. */
function size( n ) {
	const units = [ 'B', 'KB', 'MB', 'GB', 'TB' ];
	let i = 0;
	let v = n;
	while ( v >= 1000 && i < units.length - 1 ) {
		v /= 1000;
		i++;
	}
	return `${ Math.round( v * 10 ) / 10 } ${ units[ i ] }`;
}

/**
 * What a plan's limit allows, in words, by the metric VocalStack named; '' when
 * it isn't one shown here.
 *
 * @param {string}      metric The limit's metric.
 * @param {number|null} limit  Its value on the offered plan; null for no limit.
 */
export function limitText( metric, limit ) {
	if ( limit === null ) {
		return __( 'no limit', 'vocalstack' );
	}
	if ( typeof limit !== 'number' ) return '';
	switch ( metric ) {
		case 'max_transcription_seconds':
			/* translators: %s: a length such as "4 hours" */
			return sprintf( __( 'transcriptions up to %s', 'vocalstack' ), span( limit ) );
		case 'max_file_bytes':
			/* translators: %s: a file size */
			return sprintf( __( 'files up to %s', 'vocalstack' ), size( limit ) );
		case 'concurrent_transcriptions':
			/* translators: %d: number of transcriptions */
			return sprintf( __( '%d transcriptions at once', 'vocalstack' ), limit );
		case 'creates_per_hour':
			/* translators: %d: number of transcriptions */
			return sprintf( __( '%d new transcriptions an hour', 'vocalstack' ), limit );
		case 'requests_per_minute':
			/* translators: %d: number of requests */
			return sprintf( __( '%d requests a minute', 'vocalstack' ), limit );
	}
	return '';
}

/**
 * The plan VocalStack offered with a refusal: which plan allows more, and a
 * link to it on VocalStack's Billing page.
 *
 * @param {Object} props
 * @param {Object} props.upgrade What upgradeOf() returned.
 */
export default function UpgradeOffer( { upgrade } ) {
	const more = upgrade.monthlyCredit !== undefined ? __( 'monthly credit included', 'vocalstack' ) : limitText( upgrade.metric, upgrade.limit );
	return (
		<p className="vsa-upgrade">
			{ more
				? /* translators: 1: plan name, 2: what it allows */ sprintf( __( 'The %1$s plan has %2$s.', 'vocalstack' ), upgrade.name, more )
				: /* translators: %s: plan name */ sprintf( __( 'The %s plan allows more.', 'vocalstack' ), upgrade.name ) }{ ' ' }
			<Button variant="primary" size="compact" href={ upgrade.url } target="_blank" rel="noopener noreferrer">
				{ /* translators: %s: plan name */ sprintf( __( 'Upgrade to %s', 'vocalstack' ), upgrade.name ) }
			</Button>
		</p>
	);
}
