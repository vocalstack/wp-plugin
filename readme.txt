=== VocalStack ===
Contributors: vocalstack
Tags: transcription, captions, podcast, speech to text, subtitles
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 8.1
Stable tag: 0.8.2
License: MIT
License URI: https://opensource.org/licenses/MIT

Transcribe audio and video, then put players, searchable transcripts, captions, summaries and live transcription on your site.

== Description ==

VocalStack adds a Transcribe button to every audio and video file in your Media Library and to Audio and Video blocks. Transcripts are saved with the file, and you can edit them.

* Speakers are told apart, and paragraphs break where the speaker changes.
* Videos get captions automatically.
* Transcribe new uploads automatically, or only when you click.
* Transcribe a link (YouTube and other sites) or a live stream as well as a file.

**Widgets**, each a block and a shortcode:

* **Audio player** with its transcript: the sentence and the word being spoken are highlighted, and a click on any word jumps there. Plays a Media Library file, a VocalStack transcription or a public live broadcast. Listeners can read the transcript in another language and, where VocalStack has a voice for it, hear it spoken.
* **Transcript** of a Media Library file, with click-to-seek.
* **Search**: visitors search what was said across the transcriptions you publish, and play a result from the line that was found.
* **Playlist**: the transcriptions that carry a tag, played in place.
* **Summary**: a title and summary of a transcription, as show notes.
* **Transcript download**: the transcript as text, subtitles (SRT, WebVTT) or PDF.
* **Clip**: a quoted stretch of a transcription with a button that plays just that part.
* **Record button**: signed-in users record from a microphone or a browser tab and see the transcript appear as they speak.
* **Upload button**: visitors upload audio or video; it goes into your Media Library and is transcribed.

You decide who may use the Record and Upload buttons and how much they may spend, and which tags Search and Playlist may show.

**In wp-admin**, the VocalStack page lists your account's transcriptions and broadcasts. Open one to play it with its transcript, correct a line, name speakers, tag it, translate it, render a spoken translation, write a summary, share it, export it (PDF, Excel, text, Markdown, SRT, WebVTT, JSON) or copy its shortcode. Settings shows what the account has left and what it spent.

Connect with one click: press Connect VocalStack, sign in, pick the VocalStack workspace this site should use, and the site gets its own API key. Settings shows the workspace the site is connected to, with its icon, and Change picks another one. Everything the site transcribes lands in that workspace and is billed there. You can paste an API key instead.

Read more about this plugin on the [VocalStack website](https://vocalstack.com/wordpress-transcription-plugin/).

== External services ==

This plugin relies on [VocalStack](https://vocalstack.com/), a speech-to-text service, and needs a VocalStack account and API key. The key stays on your server; visitors' browsers never receive it.

What is sent, and when:

* Transcribing a Media Library file (by clicking Transcribe, automatically on upload if you turn that on, or through an Upload widget): the file's address, or the file itself if your site is not reachable from the internet, with its title and your language and speaker settings. The plugin then asks VocalStack for progress and downloads the transcript.
* Record widget: when a visitor allowed by your widget settings presses Record, your server creates a live transcription and the visitor's browser streams the audio from the chosen source (microphone or a browser tab) directly to VocalStack, which sends the transcript back to that browser. For a stream source you configure, VocalStack fetches the stream itself.
* Player widget: playing a VocalStack transcription loads its audio and transcript from VocalStack; following a public broadcast opens a connection from the visitor's browser to VocalStack to receive the live transcript and, if the visitor presses Listen, the live audio. When a listener picks another language, your server asks VocalStack for the translation, and the browser loads the spoken lines from VocalStack.
* Player, Search and Playlist widgets, "Show the video" (on by default): a transcription made from a YouTube link shows YouTube's own player, loaded by the visitor's browser from [YouTube](https://www.youtube.com/) (youtube.com for its player script, youtube-nocookie.com for the video, under YouTube's [Terms of Service](https://www.youtube.com/t/terms) and Google's [Privacy Policy](https://policies.google.com/privacy)); turn the option off and only VocalStack's audio plays. A transcription whose video VocalStack stores plays that video from VocalStack, as its audio does.
* Search widget: what a visitor types is sent by your server to VocalStack, which answers with the matching lines from the transcriptions that carry the widget's tag. Opening a result loads that transcription's audio and transcript from VocalStack, as the Player does, and for a YouTube video YouTube's player unless the widget's "Show the video" is off.
* Playlist, Summary, Transcript download and Clip widgets: your server asks VocalStack for the tag's transcriptions, a transcription's summary, its transcript as a file, or its transcript and an audio address; a clip's audio is loaded from VocalStack by the visitor's browser. Nothing about the visitor is sent. Playing a Playlist item works as the Player does, YouTube included unless the widget's "Show the video" is off.
* Transcriptions screen: for a transcription made from a YouTube link, your administrators' browsers load its thumbnail image from YouTube (i.ytimg.com).
* Admin screens (Transcriptions, Broadcasts): your administrators' actions are sent to VocalStack through your server: listing, searching, creating, renaming, tagging, correcting, translating, summarising, sharing, exporting, archiving and deleting transcriptions and broadcasts, and rendering spoken translations.
* Connecting or testing your key, opening the VocalStack page, and the Remaining and Usage cards: the key's name, its workspace (name and icon), plan, balance and what the account spent per day are read. The workspace's icon is an image your administrators' browsers load from VocalStack.
* VocalStack's public API description (`/v1/openapi.json`) is read about twice a day (hourly while it can't be read), with no account data, to learn which transcription settings the API accepts.
* VocalStack's public plan list (`/v1/billing/plans`) is read about twice a day (hourly while it can't be read), with no account data, to show administrators what the next plan up allows.
* Support screen: what an administrator writes to VocalStack support (subject and message), with the plugin's name and version, the first 64 characters of their browser's user agent and the admin language, so support knows where it came from. Unless the box below the message is unticked, the site's details are added to the message: the plugin, WordPress and PHP versions, the plugin's settings, the connected workspace and plan, how many audio and video files are in each state, recent failures, the theme and the other active plugins (never the API key). Answers are read from VocalStack.
* Speakers screen: renaming, archiving, restoring and deleting the people your workspace saved in VocalStack.
* One-click Connect: when an administrator presses Connect VocalStack or Change, their browser opens [VocalStack's dashboard](https://app.vocalstack.com/) with your site's name and the address to come back to. After they approve, your server exchanges the code VocalStack sent back for an API key. Disconnect asks VocalStack to revoke that key.

Transcription is billed to your VocalStack account ([pricing](https://vocalstack.com/pricing/)); the Widgets section of the VocalStack settings limits how much visitors can use. VocalStack [Terms of Service](https://vocalstack.com/terms/) and [Privacy Policy](https://vocalstack.com/privacy/).

== Source code and build ==

The full source code is public at https://github.com/vocalstack/wp-plugin.

The JavaScript and CSS in `build/` are compiled with @wordpress/scripts (webpack) from readable source that ships in this plugin:

* `assets/src/` – the admin screens (`build/admin/`) and the front-end widgets (`build/widgets/`).
* `blocks/` – the blocks (`build/blocks/`).

To rebuild them: `npm install`, then `npm run build` (see `package.json`). The bundles include icons from @wordpress/icons (https://github.com/WordPress/gutenberg/tree/trunk/packages/icons); every other `@wordpress/*` package is loaded from WordPress itself.

The PHP SDK in `vendor-prefixed/` is vocalstack/sdk (https://github.com/vocalstack/php-sdk), moved under the plugin's own namespace with Strauss (`scripts/build-release.sh` in the repository).

== Installation ==

1. Install and activate the plugin.
2. Open VocalStack in the admin menu, go to Settings and press Connect VocalStack: sign in, pick a workspace and click Authenticate. On a site without https, paste an API key from [Developers → API keys](https://app.vocalstack.com/developers/keys) in VocalStack instead.
3. Open an audio or video file in the Media Library and click Transcribe.

== Frequently Asked Questions ==

= Can I edit a transcript? =

Yes, on the file's edit screen. An edited transcript shows as plain text on your site, without timestamps.

= Where is my key stored? =

In your site's database, never sent to browsers. You can define `VOCALSTACK_API_KEY` in wp-config.php instead.

= How do I use another VocalStack workspace? =

In Settings, press Change next to the workspace and pick another one in VocalStack. The site gets a new key for that workspace; the old key keeps working until you revoke it in VocalStack under Developers → API keys. A key belongs to one workspace, so a pasted key or one set in wp-config.php is changed by replacing it with a key made in the other workspace. Transcripts already saved with your files stay; a transcription still running in the old workspace has to be started again.

= Why is there no Connect VocalStack button? =

One-click Connect needs a site served over https (or a local site on localhost). On a plain http site, paste an API key.

== Changelog ==

= 0.8.2 =
* An account with a saved card but auto top-up off sees a clear ask to turn it on, on the Dashboard and in Settings → Account, with a button to the VocalStack page where it's switched on. It goes away once auto top-up is on.

= 0.8.1 =
* A new major version turns the plugin off only on sites that can install it. A site whose PHP or WordPress is too old for it, or that can't update plugins from its dashboard (deployed by its host or from git), gets a warning that says what's in the way, which can be put away until the next version.
* The plan comparison also shows on the Transcriptions list and Settings → Account, and an account that has never topped up sees its own (lower) hourly limit next to the one after a top-up and the next plan's.
* The plan comparison is redesigned around the account's own limit: how many transcriptions it can start in an hour against the next plan, drawn as bars, with transcriptions at once as dots. Its button text passes contrast.
* No translations load while the plugin starts (WordPress 6.7+ notes that in debug logs).

= 0.8.0 =
* Media Library tab: tick several files (or all on the page) to transcribe, stop, edit (title, caption and description of each, in one dialog) or download their transcripts as one text file. When more files start than your VocalStack plan transcribes at once, the tab says how many start now and how many wait their turn at VocalStack.
* Out-of-date warnings: a new patch version is mentioned on the Plugins and VocalStack screens, a new minor version is a warning on every admin screen (dismissible until the next one), and a new major version turns the plugin off until it is updated: the VocalStack page leads to the update, widgets and transcripts are hidden from visitors, and no new transcription starts (those already running finish). The newer version comes from WordPress's own update check.
* Dashboard and Media Library tab: for accounts with a plan to move up to, a comparison of what it allows next to theirs (transcriptions at once and per hour, how fast live transcriptions start, file size, length, what is kept, and the monthly price and credit). Every name and number comes from VocalStack's plan list.
* An offer to turn on WordPress's automatic updates for VocalStack, on the VocalStack and Plugins screens. The plugin never turns them on by itself.

= 0.7.0 =
* When VocalStack refuses something because of your plan (a file too large, a recording too long, too many at once, out of credit), the message names the plan that allows more and links to it.
* Live recordings warn before they end: a countdown in the last ten minutes before the time limit (with a link to a bigger plan, which extends a recording already running), and a warning a minute before a recording with nothing said is ended. Recordings from a microphone or a browser tab started from this site now end after 10 minutes without speech (Settings → Transcription; VocalStack's own default is an hour, billed throughout), and say why they ended. Streams VocalStack pulls keep VocalStack's hour.
* Translate into: choose up to 10 languages new transcriptions and broadcasts are translated into as they are transcribed (Settings → Transcription, New transcription, a broadcast's settings, a transcription's Settings tab). Nothing is sent until you choose languages, and only once VocalStack's API offers it (the plugin checks).
* Broadcasts: when spoken translations start (at each pause, or at the end of each sentence) and whether listeners hear the music and room sound under them.
* Player: spoken translations of a live broadcast start sooner and are read piece by piece; the music and room sound play under them (a Background sound button turns it off); clicking a line asks for its voice first; translated lines appear as they are made; when a broadcast ends, the finished recording takes over the player.
* Player: "Show the video" (on by default). A video plays as video with its transcript following it: a Media Library video, the video VocalStack stores for a video upload or link (on plans that keep video), the Media Library video the site transcribed, or a YouTube link in YouTube's own player. Off plays the sound only. Search and Playlist have the same option for the results they play. The "Audio player" widget is now called "Player".
* Summary widget and a transcription's Summary tab show the key points VocalStack writes for recordings over five minutes.
* Search widget highlights the words found and says which searched words no line holds.
* New transcription from a podcast feed or a playlist lists its recordings to tick, with Load more (VocalStack lists them 10 at a time).
* Language pickers start on the language you last transcribed in.
* Speakers: rename, archive, restore and delete the people your workspace saved.
* Support: write to VocalStack support and read the answers from the VocalStack page; the Support tab counts new answers.
* Archive, restore and delete of many transcriptions at once use VocalStack's bulk calls.
* Fixed: the Record widget could not start a recording (it sent a setting VocalStack no longer takes).
* Fixed: exporting a transcript in another language failed with "could not reach VocalStack" when the translation took longer than 30 seconds; it now waits for the translation and then downloads.
* Fixed: a request waiting on VocalStack no longer sleeps up to a minute on a busy answer.
* Players say when the browser can't play a recording (Safari before iOS 17).
* Built on the VocalStack PHP SDK 3.2.

= 0.6.0 =
* Metadata and tags from your content: Settings → Transcription → Metadata and tags maps each Media Library file, and the post it is attached to, onto its transcription's VocalStack metadata (recorded, location, event, description, external id, external link, episode, license, and your own fields from any custom field or a fixed text) and its tags (the terms of the taxonomies you pick). They go with each new transcription and again when the file or its post is saved with changed values; a value cleared on the site is cleared in VocalStack, and tags or fields set in VocalStack itself are left alone. The external id is the file's ID unless you change it; a transcription made again takes it over from the earlier one, and an id another transcription already has is reported on the edit screen instead of stopping the transcription.
* The file's transcript panel lists the metadata and tags sent for it.
* A transcription's page has a Details tab to read and change its metadata, by the workspace's fields.
* Built on the VocalStack PHP SDK 2.8.

= 0.5.1 =
* New transcriptions ask VocalStack for a title, a summary and its translations by default (Settings → Write a title and summary for new transcriptions turns it off). A site whose settings were saved under 0.5.0 keeps the choice it saved.

= 0.5.0 =
* The player and the transcript highlight the word being spoken, and a click on a word jumps to it. Media Library files transcribed before this version highlight by sentence until their transcript is read again (correct a line, or transcribe again).
* Five new widgets, each a block and a shortcode, made from what is already transcribed: Search (visitors search what was said and play a result from that line), Playlist, Summary, Transcript download and Clip. Search and Playlist show only the transcriptions that carry the tag you name, for the tags an administrator publishes in Settings → Widgets.
* A transcription's page has a Widget tab with its shortcode and a preview, tags, a Voices tab that renders spoken translations, and "Correct the transcript": retype a line, have a line read again in another language, undo a correction.
* The Transcriptions list searches the whole account, and filters by kind and tag.
* Exports add plain text, Markdown and WebVTT, a language, and options for timestamps, speaker names and the summary.
* New transcription from a link says when you already have one of that link, and can transcribe only a part.
* Settings: a usage report, an option to write a title and summary for new transcriptions, and a Reconnect button when VocalStack no longer accepts the site's key. Disconnect asks VocalStack to revoke the key one-click Connect gave the site.
* Built on the VocalStack PHP SDK 2.5.

= 0.4.1 =
* Built on the VocalStack PHP SDK 2.3.

= 0.4.0 =
* Works with VocalStack's API where a transcription is one continuous transcript: everything the plugin reads, starts, pauses, stops, exports and plays is addressed by the transcription. Needs this version from the day VocalStack drops recordings from its API.
* The player's source is "A VocalStack transcription". Players and shortcodes saved with `source="recording"` keep working: a transcription id beside it plays as before, and a recording id says the transcription is no longer available; choose the transcription again in the block or the Widgets tab.
* A broadcast's Transcriptions tab lists the transcriptions that fed it; a live transcription's detail shows its one transcript, with no recording picker.
* Media Library jobs started before this version are followed by their transcription id.
* Built on the VocalStack PHP SDK 2.2.

= 0.3.1 =
* Change, next to the workspace, opens VocalStack's consent screen on the workspace the site is connected to.

= 0.3.0 =
* Settings shows the VocalStack workspace the site is connected to, with its icon, for a pasted key and a wp-config.php key too.
* One-click Connect: press Connect VocalStack, sign in and pick a workspace, and the site gets its own key. Pasting a key still works.
* Change, next to the workspace, connects again to pick another workspace. The key in use is replaced only once the new one is issued.
* A transcription that belongs to another workspace than the connected one says so in plain words and can be started again.

= 0.2.0 =
* Renaming a speaker in a transcript works with VocalStack's new speakers API (transcription appearances), and still with the one before it.

= 0.1.0 =
* First version.
