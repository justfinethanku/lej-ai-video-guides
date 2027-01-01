# Script format: content/<page>.json

One file per page. `content/requests.json` (the Relay Desk demo) is a complete, filmed example of a
read-only page. For a page whose filming creates records (a draft, a batch, a paid AI call), say so in `notes` and clean up by id afterwards.

```json
{
  "slug": "mail",                       // file names, bucket paths, the anchor on the Guides page
  "position": 4,                        // order on the Guides page, low first
  "title": "Mail",                      // the page's name exactly as the app's nav shows it
  "summary": "One sentence: what the page is for.",
  "asOf": "2026-09-28",                 // the day the guide matched the page; shown on the page and the title card
  "chapters": ["How Mail works", "Owed replies", "..."],   // listed on the title card; each starts with a "chapter" beat
  "notes": "What filming creates in the app and how to clean it up (by id).",
  "beats": [ ... ]
}
```

## Short guides

[The queue demo](../content/queue.json) shows the options together. With the bundled demo config, run
`npm run make -- queue`. Set `voice.engine` to `"none"` for captions without speech.

Two options go at the top of the guide script. Existing scripts keep their in-page cursor and single-line captions.

- `"cursor": "post"` records glides and clicks, then draws the pointer and click rings at 30 fps as FFmpeg
  encodes the take. The pointer moves even when the page barely repaints. Stills taken during filming omit it.
  FFmpeg positions the pointer on its output clock so buffering cannot move a click ahead of its cue.
  You can also set this in `guides.config.json` for all guides. The script takes precedence.
- `"captionStyle": "sentence"` starts a new cue for each sentence. Each cue fits up to two lines of 42 characters.
  Long sentences and long pauses can split a cue. The saved edit plan carries the style into both the burned
  captions and the WebVTT file. Leave space for two lines below the picture if using `edit.frame`.

Two settings go in `guides.config.json`.

- `"voice": { "engine": "local", "said": { "FAQ": "F ay Q" } }` gives the voice a literal, case-sensitive
  pronunciation. Keep writing `FAQ` in the script, captions and word cues. The kit records which words
  changed so an unrelated phrase that sounds the same keeps its spelling. This also works with ElevenLabs.
- `"stayOff": ["billing.example"]` blocks requests to that host and its subdomains in the filming browser,
  including on other ports. Use hostnames without paths or protocols. Service workers are disabled when the
  list is set. The browser also blocks hostname resolution on redirects. Use network isolation for jobs
  that require a sandbox.

### Cards

Use `graphic.hold` for extra seconds after the normal narration tail, for example `"hold": 1.5`. Both cards
use the project's brand colors and font. Give them short lines and cue words in reveal order.

`Ask` reveals the question, each answer row, then an optional follow-up (`then`). The `source` label is optional.

```json
{
  "kind": "Ask",
  "hold": 1,
  "props": {
    "who": "You",
    "question": "What needs a reply?",
    "source": "Requests",
    "answer": [{ "head": "Open", "text": "Start with urgent requests." }]
  },
  "cues": [0, "Open"]
}
```

`Steps` reveals the heading, then each part in reading order. Use `text`, `button` or `address` for each part.

```json
{
  "kind": "Steps",
  "props": {
    "head": "Filter the queue",
    "rows": [[{ "kind": "text", "text": "Priority" }, { "kind": "button", "text": "Urgent" }]]
  },
  "cues": [0, "Priority", "Urgent"]
}
```

## A beat

Every beat has an `id` (unique, short: `m01`, `f11r`) and `say` (the narration). Then exactly one of:

- `"graphic": {"kind": "TitleCard"}`: the opening card (product, page, summary, chapters, as-of date).
- `"graphic": {"kind": "Flow", "props": {"heading": "...", "steps": [{"title": "...", "text": "..."}]}, "cues": ["word", ...]}`:
  a diagram whose steps appear as the narration says each cue word.
- `"graphic": {"kind": "<Composition>", "props": {...}, "cues": ["word", ...]}`: any other Remotion composition you
  register in `src/Root.tsx` (a mock of another app, a terminal, a closing card). It gets the script's `props`, plus
  `cues` (the frame each cue word is said) and `frames` (the beat's length), so it can time itself to the voice.
- `"shot": {...}`: the live app, filmed in time with the narration.

Optional on any beat:

- `"chapter": "Owed replies"`: this beat starts a chapter (chapter title lower third; a timeline marker in Resolve).
- `"captions": "top"` or `"bottom"`: where the FFmpeg edit burns this beat's captions. Without it they go to the
  bottom, or to the top when the beat points at something in the bottom strip.
- `"lower": {"title": "8 seconds to undo", "text": "Then the email is gone", "at": "eight"}`: a lower third from that word.
- `"callouts": [{"mark": "<name>", "label": "Send one", "note": "optional second line", "at": "Send", "until": "all", "side": "top|bottom|left|right", "dim": true}]`:
  a ring and label on a recorded element from one word to another (or to the beat's end). `dim: true` darkens
  everything else. When the next dimmed callout in the beat starts within half a second, the page stays dark and
  this ring and label stay up until then.
- `"zoom": [{"mark": "<name>", "at": "word", "until": "word", "scale": 1.5}]`: push in on an element. Keep zooms and
  callouts at different moments: callout positions are drawn for the unzoomed frame. A zoom takes 0.6 s to push in
  (arriving on `at`) and 0.6 s to pull back (finishing on `until`, or just before the beat ends). The build refuses
  a zoom it can't deliver as written: on a `media` or `graphic` beat (only filmed takes record marks), on a mark the
  take didn't record, with a `scale` of 1 or less, with `until` at or before `at`, or starting less than 0.6 s after
  the previous zoom in the same beat ends.
  Use `{"mark": "queue", "at": "priority", "tight": true, "scale": 1.3, "py": 0.46}` to keep the requested
  scale even when the page is too wide. This may crop the sides of a wide mark. The pivot follows the mark
  by default. Optional `py` sets its vertical position from 0 at the top to 1 at the bottom.

## A shot

```json
"shot": {
  "url": "/mail",                 // where to start
  "continue": true,               // start from where the previous beat's take left the page (url is the fallback)
  "settle": 3000,                 // ms to wait after loading before filming
  "prep": [ steps ],              // unfilmed setup: waiting for AI drafts, warming a slow file, opening a menu
  "steps": [ steps ],             // filmed, each landing on its "at" word
  "min": 20                       // optional minimum take length in seconds
}
```

Steps (each may have `"at": "<word>"`, `"<word>#2"` for its second time, or a number of seconds; `"name"` names the
recorded box for callouts and zooms, defaulting to the selector):

| Step | Does |
| --- | --- |
| `{"click": sel}` | glides the cursor there (arriving on the word) and clicks |
| `{"hover": sel}` / `{"move": sel}` | glides there and rests (hover states show) |
| `{"into": sel, "type": "text", "delay": 45}` | clicks the field and types |
| `{"type": "text"}` | types wherever the caret already is (click the field, `{"press": "ControlOrMeta+End"}`, then type to add to the end) |
| `{"press": "Escape"}` | a key; `ControlOrMeta+A` works |
| `{"slide": sel, "offset": 12, "ms": 700}` | ease the target to 12 px below the nearest scrolling panel's top, falling back to the page. Movement starts on the cue. Filming prints `SLOW` when the computer could not keep up with the move; film that beat again |
| `{"select": "#priority", "option": "high"}` | choose an option by value in a native select. For a label use `"option": {"label": "High"}` |
| `{"drag": "#item", "to": "#tray", "ms": 1300}` | press on the cue, glide to the target center and release. Keep both elements visible |
| `{"scroll": 600, "over": sel}` | a smooth wheel scroll over an element |
| `{"wait": ms}` / `{"waitFor": sel}` / `{"waitGone": sel}` | wait for time, for something to appear, or to go away |
| `{"goto": "/path"}` | navigate |
| `{"top": sel, "offset": 16}` | jumps an element to the top of the view, `offset` px below the edge; instant, so use it in `prep` |
| `{"mark": "name", "sel": sel}` | record an element's box without moving the cursor |
| `{"still": "name", "sel": sel, "pad": 16}` | a PNG of the page (or of one element) |

Selectors are Playwright selectors (`text=…`, `role=button[name="…"]`, CSS with `:has-text("…")`); the first match is
used, so scope them (`.cards > li:first-child …`) and prefer a stable row (`tbody tr:has-text("Test batch")`) over
`first-child` on live data that changes.

Word matching ignores case and punctuation, and hyphenated words join ("follow-up" → `followup`). A word the
narration doesn't say stops the filming of that beat with an error naming it.

## Writing the narration

- One idea per beat, 10–30 seconds. Short sentences; second person.
- Name controls by their exact label, in the order the eye finds them.
- The first time the page does something that can't be undone or costs money, say so in that beat.
- Spell out what TTS mispronounces ("Series Three" for "III").
- The title card and the last beat point to the written guide for the details the video leaves out.
