/**
 * A saved card, but auto top-up is off: ask to turn it on, whatever the
 * balance, so transcriptions don't stop when the credit runs out. Gone once
 * VocalStack reports it on (the balance is cached for a minute).
 */
import { Button } from '@wordpress/components';
import { __ } from '@wordpress/i18n';

/**
 * @param {Object} props
 * @param {Object} props.balance The `/vocalstack/v1/balance` summary.
 */
export default function AutoTopUpNotice( { balance } ) {
	if ( ! balance?.autoTopUpOff ) {
		return null;
	}
	return (
		<div className="vs-autotopup" role="status">
			<div className="vs-autotopup__text">
				<strong>{ __( 'Turn on auto top-up so your transcriptions keep running', 'vocalstack' ) }</strong>
				<span>{ __( 'Your card is saved. When your credit runs low, VocalStack tops it up for you, so you never have to remember.', 'vocalstack' ) }</span>
			</div>
			<Button variant="primary" className="vs-autotopup__button" href={ balance.autoTopUpUrl } target="_blank" rel="noreferrer">
				{ __( 'Turn on auto top-up', 'vocalstack' ) }
				<span aria-hidden="true"> ↗</span>
			</Button>
		</div>
	);
}
