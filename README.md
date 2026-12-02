# VocalStack for WordPress

The VocalStack dashboard inside wp-admin, a Transcribe button on every audio and video file, and public widgets (players, record buttons, upload buttons) as blocks and shortcodes.

Read more about the [VocalStack transcription and translation plugin for WordPress](https://vocalstack.com/wordpress-transcription-and-translation-plugin/) on the [VocalStack website](https://vocalstack.com/).

Built on the PHP SDK [`vocalstack/sdk`](https://github.com/vocalstack/php-sdk). The API key stays on the server: browsers never receive it.

## In wp-admin: VocalStack (admin menu)

| Tab | |
|---|---|
| **Transcriptions** | Every transcription on the account, like app.vocalstack.com/transcriptions: search, active/archived, "From this site", select and archive, restore, delete permanently. **New transcription** from an upload (into the Media Library), a link, or live (microphone, a tab's sound, or a stream URL). The detail screen has the player, timed transcript, speaker names, translation, summary, share links, export (PDF, XLSX, SRT, JSON), settings, retry and rename. |
| **Broadcasts** | Like app.vocalstack.com/broadcasts: list, create, settings (code, access, language), audio sources (add, check, record from), its transcriptions, share links, archive. |
| **Media Library** | Every audio and video file with its transcript state, language, speakers and a play button. |
| **Widgets** | A shortcode generator with preview, and how to restyle widgets. |
| **Settings** | Account (the connected workspace, one-click Connect, minutes remaining), Transcription defaults, Display (captions), Widgets (who may record or upload, and how much). |

Each audio/video attachment also gets a transcript panel on its edit screen, and Audio/Video blocks get one in the block editor.

**Who sees it:** the `vocalstack_manage` capability, which administrators have. Grant it to other roles with a role editor; changing the API key still needs `manage_options`.

## Connecting, and the workspace

A VocalStack API key belongs to one **workspace**: everything the site makes with it lands there and is billed there. **Settings → Account** shows that workspace with its mark, drawn as the VocalStack dashboard draws it (its own icon; a person for the personal workspace; else its initials on its colour). It is read from `GET /v1/me` whenever the connection is checked, and again after an hour.

- **Connect VocalStack** (one click). OAuth 2.0 authorization code with PKCE, where the token is an API key (`src/Connect.php`): `POST /wp-json/vocalstack/v1/connect` keeps a state and a verifier for that administrator for ten minutes and answers the consent screen's address; the person signs in, picks a workspace and clicks Authenticate; VocalStack redirects to `wp-admin/admin-post.php?action=vocalstack_connect`, which checks the state, redeems the code at `POST /v1/connect/token` from the server and stores the key where a pasted key is stored. The key asks for `read write` on the whole workspace (`reach=account`) and never passes through a browser. Administrators (`manage_options`) only.
- **Change**, next to the workspace, runs Connect again to pick another workspace. The consent screen starts on the workspace the site is connected to: the link carries `workspace=<id>` when the kept workspace id is a uuid (the stored value only; nothing is asked of VocalStack to start). The key in use is replaced only once the new one is issued; Cancel or a failure leaves it untouched. The old key keeps working until it is revoked in VocalStack under Developers → API keys.
- **Paste a key** still works, and is the only way on a site without https: VocalStack sends the code only to an https address, or to http on `localhost` / `127.0.0.1`.
- **`VOCALSTACK_API_KEY`** in wp-config.php wins over both; Settings shows its workspace and offers no Change.

After a change, transcripts saved with Media Library files stay. A job that was still running in the old workspace fails with a sentence saying it belongs to another workspace, and the file can be transcribed again.

## Metadata and tags

**Settings → Transcription → Metadata and tags** maps a Media Library file, and the post it is attached to ("Post" below), onto its VocalStack transcription (`src/Metadata.php`):

- **System fields:** `recordedAt`, `location`, `event`, `description`, `externalId`, `externalUrl`, `episode` (a number), `license`. Each comes from one source: the file's ID, title, caption, description, upload date, address or attachment page; the post's ID, title, excerpt, permalink (published posts only) or publish date; a custom field of the file (`meta:<key>`) or of the post (`parent_meta:<key>`); or fixed text (`text:<value>`). A value that does not fit the field (a date that does not parse, an episode that is not a number, a link that is not one) is left out.
- **External id** defaults to the file's ID, so a new site sends it with no setup. VocalStack keeps it unique per workspace: transcribing a file again first clears it on the earlier transcription, and an id another transcription already has starts the transcription without it and shows a notice on the edit screen (and in the transcript panel).
- **Your own fields:** `[{ key, source }]`, sent under `metadata.custom.<key>`; VocalStack makes a field it does not have yet, typed by the value. Up to 30.
- **Tags:** the terms of the chosen taxonomies on the file and on its post. Tags are matched by name in any case; a missing one is made.
- **When:** with every new transcription, and on every save of the file or of its post (`wp_after_insert_post`, so block editor terms count), only when the mapped values changed since the last send (a fingerprint in `_vocalstack_meta_sent`). Only keys and tags the plugin sent are ever cleared or untagged. A refusal is kept in `_vocalstack_meta_error` and the next save tries again.
- **Filter:** `vocalstack_metadata` (`array{metadata, tags}`, attachment ID) changes what is sent.

A transcription's page under **Transcriptions** has a **Details** tab with the workspace's fields (`GET /v1/metadata-fields`) to read and change its metadata; only changed fields are sent, an emptied one is cleared. Widgets do not show metadata: the site's key reads private fields too.

## Widgets

Each widget is a block and a shortcode, with the same options.

```
[vocalstack_player source="media" id="123"]                  a Media Library file
[vocalstack_player source="transcription" id="<transcription id>"]   a VocalStack transcription
[vocalstack_player source="broadcast" id="<broadcast id>"]   follow a public broadcast live
[vocalstack_record sources="mic,tab" max_record_minutes="10" language="en"]
[vocalstack_record sources="stream:https://radio.example/live.mp3"]
[vocalstack_upload accept="audio" max_upload_mb="100"]
[vocalstack_transcript id="123" player="1"]
[vocalstack_search tag="Podcast" meaning="1"]                search what was said, inside one tag
[vocalstack_playlist tag="Podcast" limit="20"]               the tag's transcriptions, played in place
[vocalstack_summary source="transcription" id="<transcription id>"]
[vocalstack_download source="media" id="123" formats="txt,srt,vtt,pdf"]
[vocalstack_clip source="media" id="123" start="1:30" end="1:52" cite="Ana"]
```

Common options: `title`, `transcript`, `timestamps`, `speakers`, `style="card|minimal"`; record and upload also take `access="logged_in|roles|nobody"` with `roles="editor,author"`, and `label`.

- **Player.** A Media Library file plays from the site. A VocalStack transcription plays from VocalStack with a media token that reads only that transcription; `source="recording"` from before 0.4.0 is read as `transcription` (a saved recording id then says it is no longer available). A broadcast is followed over VocalStack's sockets: the transcript as it is spoken, the live audio on **Listen live** (WebCodecs browsers), and the last transcription between broadcasts. **Only public broadcasts**: the public API can't issue listener tokens for private ones.
- **Record.** **Signed-in users only.** WordPress opens the recording and the browser streams to VocalStack with a socket URL good for that one transcription; the transcript appears as people speak. Tab audio works in Chrome and Edge on a computer. A stream source is fetched by VocalStack.
- **Upload.** The file goes into the Media Library and is transcribed; the visitor sees the transcript when it is ready.
- **Search and Playlist.** They show only the transcriptions that carry the tag the widget names, and only for tags an administrator has published in Settings → Widgets (tag a transcription on its page under Transcriptions). The site's key reads the whole workspace, so a published tag is the boundary: naming a tag in a shortcode is not enough to show it. Untagging a transcription, or unpublishing the tag, takes it out of search and playlists and stops the players they opened; cached results can show for a few minutes more. `meaning="1"` adds VocalStack's search by meaning, at most 40 an hour for the site (`vocalstack_vector_searches_per_hour`). A result opens a player at the line that was found.
- **Summary.** VocalStack's title and summary of a transcription. A page view never orders one: write it on the transcription's Summary tab, or turn on "Write a title and summary for new transcriptions" in Settings → Transcription.
- **Transcript download.** Links to the transcript as `txt`, `md`, `srt`, `vtt` or `pdf`.
- **Clip.** The words said between `start` and `end`, with a button that plays that stretch. The audio address a visitor's browser gets is the whole recording's, as with the player: a clip is a quote, not a way to keep the rest private.

The five above start no transcription, so they have no spending limit of their own. Their answers are cached and each visitor gets a small number of new searches and downloads a minute.

### Spending limits

Everything a widget does is billed to the site's VocalStack account. In **Settings → Widgets** an administrator sets ceilings that no block or shortcode can exceed: who may use the widgets (everyone applies to uploads only; recording always needs a login), the longest recording, minutes per user and per site per day, upload size and uploads per user per day. A recording reserves its maximum length when it starts and is settled to its real length when it ends.

Widget options travel through the visitor's browser signed with the site's salts (`Widgets\Ticket`); an edited option is refused.

### Restyling

1. **Custom properties.** Widgets read their look from `--vocalstack-*` properties that default to the theme's presets; all plugin selectors sit in `:where()`, so any theme rule wins:
   ```css
   .vocalstack-widget {
     --vocalstack-accent: #b91c1c;
     --vocalstack-radius: 0;
   }
   ```
2. **Templates.** Copy `templates/<name>.php` (`player`, `record`, `upload`, `transcript`) to `yourtheme/vocalstack/<name>.php`. The scripts find elements by `data-part`, so classes and markup can change. Filter: `vocalstack_template`.
3. **Blocks.** Colour, typography, spacing and border supports, and Card / Minimal styles, so theme.json and the Site Editor style them.

A widget's stylesheet loads only on pages that show it; `add_filter( 'vocalstack_load_styles', '__return_false' )` drops them all.

## Configuration

| | |
|---|---|
| `VOCALSTACK_API_KEY` | Wins over a key pasted in the settings. |
| `VOCALSTACK_API_URL`, `VOCALSTACK_DASHBOARD_URL` | Another environment, such as staging. |
| `vocalstack_file_url` | The address VocalStack fetches a Media Library file from; `''` uploads the file. |
| `vocalstack_can_transcribe`, `vocalstack_is_transcribable` | Who may transcribe, and which files. |
| `vocalstack_speaker_label` | Name the speakers. |
| `vocalstack_visitor_ip` | The visitor IP for daily limits behind a proxy. |
| `vocalstack_transcriber`, `vocalstack_http_client` | Swap the VocalStack client or its HTTP layer (tests do). |

## Develop

Requires Docker (Colima works), Node and Composer.

```sh
composer install
npm install
npm run build          # admin, widgets and blocks
npx wp-env start       # http://localhost:8888 (admin / password)
```

VocalStack can't reach `localhost`, so locally a Media Library file is uploaded rather than fetched by URL. For the URL path, expose the site with a tunnel or return a public address from `vocalstack_file_url`.

## Test

```sh
npm run test:php       # PHPUnit in wp-env's tests container
composer lint          # PHPCS: WordPress Coding Standards + PHP 8.1 compatibility
npm run test:js        # Jest: the workspace mark's initials and colour, as the dashboard computes them
```

The tests never reach VocalStack: the bootstrap fails any request to it. They run the real SDK over `tests/php/FakeHttp.php`, or `FakeTranscriber.php` for the Media Library jobs. Check against the real API by hand with short clips; live and file transcriptions are billed per minute, with a minimum per transcription.
