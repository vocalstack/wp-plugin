/**
 * What the account spent lately: per day, per kind, and how much of it this
 * site's key made (`GET /v1/billing/usage`).
 */
import { Card, CardBody, CardHeader, Notice, SelectControl, Spinner } from '@wordpress/components';
import { useEffect, useMemo, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { useMe } from './lib/account';
import { errorMessage, vs } from './lib/api';

const day = ( offset ) => {
	const d = new Date( Date.now() - offset * 86400000 );
	return `${ d.getFullYear() }-${ String( d.getMonth() + 1 ).padStart( 2, '0' ) }-${ String( d.getDate() ).padStart( 2, '0' ) }`;
};
const money = ( v ) => Number( v ?? 0 ).toLocaleString( undefined, { style: 'currency', currency: 'USD' } );
const minutes = ( s ) => Math.round( ( s ?? 0 ) / 60 ).toLocaleString();

/**
 * Usage rows summed by one of their fields.
 *
 * @param {Array}  rows Rows of `GET /v1/billing/usage`.
 * @param {string} key  `date`, `kind` or `source`.
 * @return {Object} `{ value: { amount, seconds } }`.
 */
export function sumBy( rows, key ) {
	const out = {};
	for ( const r of rows ?? [] ) {
		const k = r[ key ];
		out[ k ] ??= { amount: 0, seconds: 0 };
		out[ k ].amount += Number( r.amount ?? 0 );
		out[ k ].seconds += Number( r.seconds ?? 0 );
	}
	return out;
}

export default function UsageCard() {
	const me = useMe();
	const [ days, setDays ] = useState( '30' );
	const [ data, setData ] = useState( null );
	const [ error, setError ] = useState( '' );

	useEffect( () => {
		let live = true;
		setData( null );
		setError( '' );
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		vs( 'billing/usage', { query: { startDate: day( Number( days ) - 1 ), endDate: day( 0 ), tz } } ).then(
			( r ) => live && setData( r ),
			( e ) => live && setError( e?.code === 'forbidden' ? __( 'This API key is not allowed to see the account’s usage.', 'vocalstack' ) : errorMessage( e ) )
		);
		return () => {
			live = false;
		};
	}, [ days ] );

	const view = useMemo( () => {
		if ( ! data ) return null;
		const byDay = sumBy( data.rows, 'date' );
		const byKind = sumBy( data.rows, 'kind' );
		const bySource = sumBy( data.rows, 'source' );
		const dates = Object.keys( byDay ).sort();
		const peak = Math.max( 0.000001, ...dates.map( ( d ) => byDay[ d ].amount ) );
		const total = data.total ?? dates.reduce( ( t, d ) => t + byDay[ d ].amount, 0 );
		const sources = Object.entries( bySource )
			.map( ( [ id, v ] ) => ( { id, ...v, name: ( data.sources ?? [] ).find( ( s ) => s.id === id )?.name ?? id } ) )
			.sort( ( a, b ) => b.amount - a.amount );
		return { byDay, byKind, dates, peak, total, sources };
	}, [ data ] );

	const kinds = [
		[ 'file', __( 'Files and links', 'vocalstack' ) ],
		[ 'live', __( 'Live', 'vocalstack' ) ],
	];

	return (
		<Card className="vocalstack-usage">
			<CardHeader>
				<h2>{ __( 'Usage', 'vocalstack' ) }</h2>
				<SelectControl
					label={ __( 'Period', 'vocalstack' ) }
					hideLabelFromVision
					value={ days }
					options={ [
						{ value: '7', label: __( 'Last 7 days', 'vocalstack' ) },
						{ value: '30', label: __( 'Last 30 days', 'vocalstack' ) },
						{ value: '90', label: __( 'Last 90 days', 'vocalstack' ) },
					] }
					onChange={ setDays }
					__nextHasNoMarginBottom
				/>
			</CardHeader>
			<CardBody>
				{ error && <Notice status="warning" isDismissible={ false }>{ error }</Notice> }
				{ ! view && ! error && <Spinner /> }
				{ view && (
					<>
						<div className="vocalstack-balance__stats">
							<div className="vocalstack-balance__stat">
								<div className="vocalstack-balance__label">{ __( 'Spent', 'vocalstack' ) }</div>
								<div className="vocalstack-balance__value">{ money( view.total ) }</div>
								<div className="vocalstack-balance__help">{ __( 'The whole account', 'vocalstack' ) }</div>
							</div>
							<div className="vocalstack-balance__stat">
								<div className="vocalstack-balance__label">{ __( 'This site', 'vocalstack' ) }</div>
								<div className="vocalstack-balance__value">{ money( view.sources.find( ( s ) => s.id === me.apiKeyId )?.amount ) }</div>
								<div className="vocalstack-balance__help">{ __( 'Made with this site’s key', 'vocalstack' ) }</div>
							</div>
							{ kinds.map( ( [ kind, label ] ) => (
								<div className="vocalstack-balance__stat" key={ kind }>
									<div className="vocalstack-balance__label">{ label }</div>
									<div className="vocalstack-balance__value">
										{ minutes( view.byKind[ kind ]?.seconds ) }
										<span className="vocalstack-balance__unit">{ __( 'min', 'vocalstack' ) }</span>
									</div>
									<div className="vocalstack-balance__help">{ money( view.byKind[ kind ]?.amount ) }</div>
								</div>
							) ) }
						</div>
						{ view.dates.length === 0 ? (
							<p className="description">{ __( 'Nothing was transcribed in this period.', 'vocalstack' ) }</p>
						) : (
							<>
								<div className="vocalstack-usage__chart" role="img" aria-label={ __( 'Spend per day', 'vocalstack' ) }>
									{ view.dates.map( ( d ) => (
										<span
											key={ d }
											className="vocalstack-usage__bar"
											style={ { height: `${ Math.max( 2, Math.round( ( view.byDay[ d ].amount / view.peak ) * 100 ) ) }%` } }
											/* translators: 1: date, 2: dollars, 3: minutes */
											title={ sprintf( __( '%1$s: %2$s, %3$s min', 'vocalstack' ), d, money( view.byDay[ d ].amount ), minutes( view.byDay[ d ].seconds ) ) }
										/>
									) ) }
								</div>
								<table className="widefat striped vocalstack-settings__table">
									<thead>
										<tr>
											<th>{ __( 'Made by', 'vocalstack' ) }</th>
											<th>{ __( 'Minutes', 'vocalstack' ) }</th>
											<th>{ __( 'Spent', 'vocalstack' ) }</th>
										</tr>
									</thead>
									<tbody>
										{ view.sources.slice( 0, 8 ).map( ( s ) => (
											<tr key={ s.id }>
												<td>{ s.id === me.apiKeyId ? sprintf( /* translators: %s: key name */ __( '%s (this site)', 'vocalstack' ), s.name ) : s.name }</td>
												<td>{ minutes( s.seconds ) }</td>
												<td>{ money( s.amount ) }</td>
											</tr>
										) ) }
									</tbody>
								</table>
							</>
						) }
					</>
				) }
			</CardBody>
		</Card>
	);
}
