# VocalStack for WordPress: architecture

How the plugin reproduces the VocalStack dashboard inside wp-admin and offers
public widgets, without ever giving a browser the site's API key.

## Decisions (2026-10-19)

| | |
|---|---|
| Transcriptions tab | The whole VocalStack account, like app.vocalstack.com/transcriptions, with a "From this site" filter; rows link to their Media Library file when there is one. |
| Broadcasts tab | Like app.vocalstack.com/broadcasts. |
| Detail screens | Full detail views inside WordPress (player, timed transcript, summary, speakers, languages, share links, rename, archive/restore, purge). |
| Admin look | WordPress-native styling, dashboard layout and information. |
| Admin actions | Create, edit, archive/restore, purge (typed confirmation). |
| Widgets | Audio player, Record (live transcript; microphone, tab/screen audio, stream URL), Upload. Each is a block **and** a shortcode, one renderer. |
| Player sources | Media Library files, VocalStack transcriptions, live broadcasts. |
| Upload target | Media Library attachment, then transcribed. |
| Widget access | The site owner decides per widget (everyone / logged-in / roles) with limits. |
| Styling | CSS custom properties + stable classes, theme template overrides, theme.json / block supports. |
| Delivery | All at once. |

## Two kinds of server routes

**Admin (dashboard mirror).** The admin screens talk to VocalStack through
one authenticated pass-through, `/wp-json/vocalstack/v1/api/<path>`, instead
of forty hand-written routes. It:

- requires the `vocalstack_manage` capability (administrators by default; a
  site can grant it to other roles) and WordPress's REST nonce;
- forwards only an allowlist of method + path patterns (transcriptions,
  broadcasts, share links, languages, billing reads), never
  `connect/*`, billing writes or anything not listed;
- adds the key server-side, streams uploads, and passes VocalStack's status
  and error envelope through unchanged so the UI shows VocalStack's messages.

**Public (widgets).** Narrow routes, one per job, each checking a signed
widget ticket and the site's policy before spending anything:

- `POST widgets/record/start`: creates the live transcription, returns a
  short-lived publish token and socket URL for that one transcription.
- `POST widgets/record/stop`.
- `POST widgets/upload`: the file goes into the Media Library, then the
  existing transcription job runs.
- `GET widgets/player/source`: a short-lived media URL for a VocalStack
  transcription, or the follow credentials for a live broadcast.

**Public, read-only (`src/Widgets/Library.php`).** Search, playlist, summary,
download and clip show what is already transcribed; nothing in them starts a
transcription, so they need no spending ceiling. Two rules instead:

- *A published tag is the boundary.* The site's key reads the whole workspace,
  so `GET widgets/search`, `GET widgets/playlist` and
  `GET widgets/library/player` act only inside the tag named in the widget's
  ticket, resolved to its id server-side, and only if an administrator
  published that tag (Settings → Widgets, `public_tags`): a ticket is signed
  for whoever writes a shortcode, so a contributor must not be able to publish
  a tag by naming it. A player for a search hit or a playlist item is issued
  only after checking the transcription carries the tag, and its own ticket
  carries the tag too, so `widgets/player/source` and `/translation` keep
  checking: untagging takes the transcription down.
- *Answers are shared and metered.* Answers are cached in transients, misses
  included, and each visitor gets a few new searches, player opens, clips and
  downloads a minute. Search by meaning has a site-wide hourly budget under the
  plan's own. The summary widget only reads a summary; it never orders one.
  The cache keys carry a generation number that any admin write through the
  pass-through bumps (a tag, a correction, a summary, an archive), so those
  show within a request, not after the cache's lifetime.

`GET widgets/download` serves text formats and PDF only (never JSON or XLSX),
and only the formats the widget's ticket lists. `GET widgets/clip` answers with
an audio address carrying a media token and the words between the clip's times.

**Connection.** `POST connect` starts one-click Connect and
`admin-post.php?action=vocalstack_connect` finishes it (`src/Connect.php`):
OAuth 2.0 authorization code with PKCE, the state and verifier kept in a
transient per administrator, the code redeemed server to server, the key
stored where a pasted key is. The pass-through still never forwards
`connect/*`. `GET settings` carries the key's workspace (`src/Workspace.php`:
kept with a fingerprint of the key it was read for, re-read hourly because the
icon's link is signed for a limited time).

## Widget tickets: why a visitor can't tamper with a widget

A widget's configuration (what it records into, max duration, who may use it,
which transcription it plays) is written by a post author. That configuration is
rendered into the page, and the visitor's browser sends it back when it acts.
So the server signs it:

    ticket = base64(config) . "." . hmac_sha256(config, wp_salt('auth') . 'vocalstack-widget')

Public routes verify the ticket and act on the signed config only. A visitor
who edits the HTML gets a signature mismatch. A ticket names one widget's
config, so it can't be reused to play another transcription or raise a limit.

## Spending policy

Global ceilings, set by administrators in Settings → Widgets, which no
shortcode or block can exceed:

- who may use billable widgets at all: everyone / logged-in / roles;
- max minutes per recording, per user (or per IP for visitors) per day, and
  site-wide per day;
- whether visitors may upload, and the largest file.

A widget's own options can only narrow these. Counters live in a small table
keyed by user ID or a hashed IP and day, so a refused request costs nothing.
VocalStack's own limits (balance, concurrency, the plan's longest
transcription) still apply on top; the widget shows their refusal. Every live
recording the site captures in a browser (microphone or tab: Record widget,
Live tab) sends `maxSilenceS` from Settings → Transcription (10 minutes by
default): VocalStack's own default is an hour, billed throughout, for a tab
someone forgot. Pulled streams keep VocalStack's hour (music or a break
counts as silence).

VocalStack refuses settings it doesn't know (422). A setting newer than some
deployments (`translate`, contract 2.7) is sent only when chosen and only once
the API's `/v1/openapi.json` lists it (`Capabilities`, cached 12 hours; the
admin hides the pickers until then).

When VocalStack refuses on a plan limit its error carries `details.upgrade`
(the plan with more, and a Billing link). The pass-through passes it on as is;
the plugin's own routes (`Jobs::start`) pass it only to users with
`vocalstack_manage`, through `TranscriberError::visible()`. The admin screens
keep errors as message strings, so `errorMessage()` remembers the offer by
message and `ErrorNotice` shows it.

Plan limits are VocalStack's, never the plugin's (WordPress.org guideline 5:
no paid locks in plugin code). The Media Library's bulk Transcribe starts
every file; VocalStack runs as many at once as the plan allows and queues the
rest. The tab only explains this, from `/balance` (`concurrentLimit`,
`running`, `planId`, read from the billing answer's `limitsUsage`).

`Updates` compares this version with the one WordPress's own update check
found on WordPress.org (`update_plugins` transient). A newer major version
locks the plugin (`Plugin::boot` registers only `Updates::register_locked`,
`Media`, `Jobs`, `Lock` and `Metadata`; `Jobs::start` refuses). Automatic
updates are offered, never switched on: the WordPress.org plugin team asks
plugins not to change update settings.

## Styling a theme can override

1. **Classes and custom properties.** Every widget uses `vocalstack-*` BEM
   classes and reads its look from `--vocalstack-*` custom properties
   (accent, text, surface, border, radius, font, gap). Their defaults fall back to the
   theme's presets: `--vocalstack-accent: var(--wp--preset--color--primary, #245b8f)`.
   A theme overrides a property in its own CSS, at the low specificity of
   `:where()`.
2. **Template overrides.** Each widget's HTML comes from
   `templates/<widget>.php`; a theme can copy it to
   `yourtheme/vocalstack/<widget>.php` (child theme first), as WooCommerce
   does. Filter: `vocalstack_template`.
3. **theme.json / blocks.** The blocks declare `color`, `typography`,
   `spacing` and `border` supports, so the Site Editor and theme.json style
   them; block style variations (`is-style-minimal`, `is-style-card`) ship too.

The stylesheet is split per widget and only enqueued when a widget renders.

## Admin app

One React app on the VocalStack page, with hash routes:

    #/transcriptions            list (search, active/archived, select mode)
    #/transcriptions/<id>       detail
    #/broadcasts, #/broadcasts/<id>
    #/media                     Media Library audio/video (the current table)
    #/widgets                   shortcode generator + live preview
    #/speakers, #/speakers/archived   saved speakers: rename, archive, delete
    #/support, #/support/new, #/support/<id>   VocalStack support requests
    #/settings/<section>        account, transcription, display, widgets

The current tabs become routes; `&tab=` links keep working.

## Live recordings: warnings before VocalStack ends them

VocalStack announces the time limit and the silence limit (`recording.expiring`,
`recording.silence`) on listener sockets only, never on the publisher's, and a
listener socket for a private recording needs a credential a browser must not
get. So the publisher works them out itself (`widgets/shared/live-limits.js`):
the recording's `maxDurationS` and `maxSilenceS` and the time of the last line
its own socket heard (`Publisher.silentSeconds()`). `session.done`'s reason
(`max_duration`, `max_silence`) says which ended it. The admin recorder reads
the transcription again each minute near the end, because an upgrade extends a
running recording.

## Translations made in the background

Since December 2026 VocalStack translates in the background: an export in a
language waits up to 90 s and then answers `translation_pending`. No request
here waits that long: the admin export reads `GET transcript?lang=` first (it
starts the translation and says `translationPending`) and only downloads once it
is done, and the SDK client never retries (`maxRetries: 0`), since it would
sleep through `Retry-After` while a visitor or administrator waits.
