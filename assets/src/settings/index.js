/**
 * The VocalStack admin page: the account's transcriptions and broadcasts (as
 * in the VocalStack dashboard), the Media Library's audio and video, the
 * widget generator, and settings.
 */
import apiFetch from '@wordpress/api-fetch';
import { Button, Notice, Spinner } from '@wordpress/components';
import domReady from '@wordpress/dom-ready';
import { createRoot, useEffect, useState } from '@wordpress/element';
import { __, _n, sprintf } from '@wordpress/i18n';
import { vs } from './lib/api';
import { navigate, useRoute } from './lib/router';
import MediaTab from './MediaTab';
import PremiumOffer from './components/PremiumOffer';
import BroadcastDetail from './screens/BroadcastDetail';
import BroadcastsList from './screens/BroadcastsList';
import SettingsScreen from './screens/SettingsScreen';
import TranscriptionDetail from './screens/TranscriptionDetail';
import TranscriptionsList from './screens/TranscriptionsList';
import LiveScreen from './screens/LiveScreen';
import DashboardScreen from './screens/DashboardScreen';
import WidgetsScreen from './screens/WidgetsScreen';
import SpeakersScreen from './screens/SpeakersScreen';
import SupportScreen from './screens/SupportScreen';
import './settings.scss';
import './app.scss';

const NAV = [
	[ 'transcriptions', __( 'Transcriptions', 'vocalstack' ) ],
	[ 'broadcasts', __( 'Broadcasts', 'vocalstack' ) ],
	[ 'live', __( 'Live', 'vocalstack' ) ],
	[ 'speakers', __( 'Speakers', 'vocalstack' ) ],
	[ 'media', __( 'Media Library', 'vocalstack' ) ],
	[ 'widgets', __( 'Widgets', 'vocalstack' ) ],
	[ 'settings', __( 'Settings', 'vocalstack' ) ],
	[ 'support', __( 'Support', 'vocalstack' ) ],
];

/** Screens that read the VocalStack account need a connected key. */
const NEEDS_KEY = [ 'transcriptions', 'broadcasts', 'live', 'speakers', 'support' ];

function NotConnected() {
	return (
		<Notice status="warning" isDismissible={ false }>
			{ __( 'Connect a VocalStack account to see its transcriptions and broadcasts.', 'vocalstack' ) }{ ' ' }
			<Button variant="link" onClick={ () => navigate( '/settings/account' ) }>
				{ __( 'Connect an account', 'vocalstack' ) }
			</Button>
		</Notice>
	);
}

function Screen( { route, connected, onConnection } ) {
	if ( NEEDS_KEY.includes( route.section ) && ! connected ) return <NotConnected />;
	switch ( route.section ) {
		case '':
		case 'dashboard':
			return <DashboardScreen connected={ connected } />;
		case 'transcriptions':
			// #/transcriptions/new opens the list with New transcription open.
			if ( route.id && route.id !== 'new' ) return <TranscriptionDetail key={ route.id } id={ route.id } />;
			return (
				<>
					<PremiumOffer compact />
					<TranscriptionsList key={ route.id } startNew={ route.id === 'new' } />
				</>
			);
		case 'broadcasts':
			return route.id ? <BroadcastDetail key={ route.id } id={ route.id } /> : <BroadcastsList />;
		case 'live':
			return <LiveScreen key={ route.id } broadcastId={ route.id } />;
		case 'media':
			return (
				<>
					{ connected && <PremiumOffer compact /> }
					<MediaTab />
				</>
			);
		case 'widgets':
			return <WidgetsScreen />;
		case 'speakers':
			return <SpeakersScreen key={ route.id } view={ route.id } />;
		case 'support':
			return <SupportScreen key={ route.id } id={ route.id } />;
		default:
			return (
				<>
					{ connected && ( route.id || 'account' ) === 'account' && <PremiumOffer compact /> }
					<SettingsScreen section={ route.id || 'account' } onConnection={ onConnection } />
				</>
			);
	}
}

function App( { connected: initiallyConnected } ) {
	const [ connected, setConnected ] = useState( initiallyConnected );
	// Home is the dashboard: no tab of its own; the VocalStack logo comes back to it.
	const route = useRoute( '/dashboard' );
	// Support answers not read yet: a count on the Support tab, read again when leaving Support.
	const [ unread, setUnread ] = useState( 0 );
	const onSupport = route.section === 'support';
	useEffect( () => {
		if ( ! connected || onSupport ) return;
		vs( 'support/tickets' ).then(
			( r ) => setUnread( ( r?.tickets ?? [] ).filter( ( t ) => t.unread ).length ),
			() => {}
		);
	}, [ connected, onSupport ] );
	return (
		<div className="vsa-app">
			<nav className="nav-tab-wrapper vsa-nav" aria-label={ __( 'VocalStack', 'vocalstack' ) }>
				{ NAV.map( ( [ section, label ] ) => (
					<a
						key={ section }
						href={ `#/${ section }` }
						className={ `nav-tab${ route.section === section ? ' nav-tab-active' : '' }` }
						aria-current={ route.section === section ? 'page' : undefined }
					>
						{ label }
						{ section === 'support' && unread > 0 && (
							<span className="vsa-nav__count" aria-label={ /* translators: %d: number of answers */ sprintf( _n( '%d new answer', '%d new answers', unread, 'vocalstack' ), unread ) }>
								{ unread }
							</span>
						) }
					</a>
				) ) }
			</nav>
			<Screen route={ route } connected={ connected } onConnection={ setConnected } />
		</div>
	);
}

function Boot() {
	const [ connected, setConnected ] = useState( null );
	useEffect( () => {
		apiFetch( { path: '/vocalstack/v1/settings' } ).then(
			( s ) => setConnected( s.connection.source !== 'none' ),
			() => setConnected( false )
		);
	}, [] );
	return connected === null ? <Spinner /> : <App connected={ connected } />;
}

domReady( () => {
	const root = document.getElementById( 'vocalstack-settings' );
	if ( root ) createRoot( root ).render( <Boot /> );
} );
