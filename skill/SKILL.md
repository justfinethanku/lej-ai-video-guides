---
name: app-guide-videos
description: Make narrated video guides and written guides for the pages of a web app with the lej-ai-video-guides kit (github.com/justfinethanku/lej-ai-video-guides), filmed on the live app, voiced by a free local voice (or captions only, or ElevenLabs), with Remotion motion graphics and an FFmpeg edit (or DaVinci Resolve Studio), and kept current as the app changes. Use when asked for guides, tutorials, walkthrough or help videos, "a video for each page", or to update a guide after the app changed.
---

# App guide videos

A guide is one page of an app explained two ways: a narrated video that shows the page being used, and a written
guide with every button, trap and step, illustrated with stills and short clips cut from the video. The kit
makes both from a script, so a guide can be re-cut in an hour when the page changes.

The kit is the repo github.com/justfinethanku/lej-ai-video-guides: clone it (or find the existing clone in the
project as `guides-studio/`). Its README has the install commands; `docs/` has the script format, the Resolve cut
and its traps, publishing, and the checking list; read the one each step points to. The repo's Relay Desk demo (`content/requests.json`) is a
complete example script.

<approach>
The measure of a guide is whether the viewer can do the work afterwards. Every sentence of narration names something
on screen by the exact label the app shows, says what it does, and says what can't be undone or what costs money.
Length follows the page: a simple page runs four minutes, a workflow with a dozen decisions runs nine.

Work in this order, because each step feeds the next: map the page from its code, write the script, voice it, film to
the voice, draw the graphics from the film, edit, check, and publish if the person wants it published. Film the live app with the person's real
data when they say so; otherwise film a demo account. Anything filming creates in the app (a record, a draft, a paid
AI call) is agreed with the person first and cleaned up afterwards by its id.

Talk to the person in short check-ins: what you're doing now, what you found, what you need from them. Ask the
decisions that are theirs in one batch, each with a recommended option: real data or demo data; where videos are
hosted, if anywhere; which pages; which voice; whether the person's company may need a Remotion licence (see the
README); whether filming may create records or spend money; deploy when done or review
first. Propose the page list and the chapter list for each guide yourself and let them correct it.
</approach>

<instructions>
1. **Set up the kit.** Clone the kit, or copy it into the project repo as `guides-studio/` (scripts belong in git;
   media does not). Follow the README's install commands, then run `npm run first-video` to prove the machine works.
   It films only the bundled demo, so run it before editing the config (it creates `guides.config.json`; it refuses
   once the config points elsewhere). Then edit `guides.config.json`: product name, site URL, how to sign in
   (`session.from: "chrome"` borrows the
   cookies of a Chrome profile opened with `npm run chrome`, or of a running Chrome through its `DevToolsActivePort`
   file; `"none"` for public pages), media folder (outside git), brand colours, font and logo (images in `public/`),
   and, only if wanted, `voice`, `music` and `publish`. Delete `serveDir` for a live app. Run `npm run doctor`. Exclude `guides-studio/` from the app's
   build (tsconfig `exclude`, `.vercelignore` or equivalent) and add `guides-studio/node_modules/` and
   `guides-studio/out/` to `.gitignore`.
   Film with the Playwright browser the kit installs, never the person's everyday Chrome, and leave no browser
   process behind.

2. **Map each page from its code.** For each page, send a subagent to read every file behind it and return: every
   screen and URL parameter; every control top to bottom with its exact on-screen label and what it does, including
   side effects (writes data, sends, calls AI, costs money, can't be undone); every status and empty state; the
   end-to-end task flow; what a user needs to know to use it safely; and anything unfinished or dev-only. Quote
   UI strings with file:line. Then look at the live page (`npm run look /path`) to see what the data makes of
   the layout.

3. **Write the script** in `content/<page>.json` (format: `docs/script-format.md`). Open with a title card and a
   flow diagram of how the page works, then one chapter per task, then a short wrap-up. One idea per beat. Each screen
   action lands on the word that names it (`"at": "Send"`). Callouts name a thing and say what to do with it; a lower
   third states a rule worth remembering ("8 seconds to undo"). Say what is irreversible and what costs money, in the
   beat where the viewer would press it.

4. **Voice it.** `npm run voice <page>`. One WAV per beat with word timings, levelled to -16 LUFS; takes whose text
   and settings are unchanged are skipped. The default voice runs locally and prints any word it had to spell out:
   add it to `voice.pronounce`. `voice.engine: "none"` makes a captions-only guide. `"elevenlabs"` uses the person's
   own paid key; use it when they ask.

5. **Film it.** `npm run film <page>`. A headless browser at 2x films each beat on the live app in time with its
   voice, with a drawn cursor, and records the box of every element the script points at. Read a frame from each take
   (`ffmpeg -ss <t> -i take.mp4 -frames:v 1 frame.png`) and refilm any beat whose selector missed or whose page was
   still loading (put waits and warm-ups in the beat's `prep`, which runs before filming starts).

6. **Draw the graphics.** `npm run graphics <page>`. Remotion renders the title card, flow diagrams and callouts in
   the brand's look, timed from the voice and placed from the recorded boxes.

7. **Edit.** `npm run edit <page>`. FFmpeg cuts the video with zooms, callouts, lower thirds, captions, voice and
   any music, checks every zoom in the result, and writes the next version of `<page>-guide-v<N>.mp4` and `.vtt` to
   `<media>/<page>/renders/`. Steps 4 to 7 in one go: `npm run make <page>`. If the person works in DaVinci Resolve
   Studio and wants an editable timeline, use `npm run cut <page> <version>` instead (`docs/resolve.md`).

8. **Write the written guide** in `content/<page>.md`: the same page as numbered steps at the moment of action, every
   control and trap from the map (including those the video skips), calm heads-ups as quotes next to what they're
   about. Illustrate with `![alt](shot:<beat>)` (a still from the finished video with its callout) and
   `![alt](loop:<beat>)` (that beat as a silent looping clip).

9. **Publish, if wanted.** `npm run publish <page> <version>` cuts the stills and clips from the render into a folder
   with the video and written guide. It uploads only when `publish.type` is `"supabase"` (`docs/publishing.md`, with a
   ready Guides page for Next.js in `site-example/`); ask before the first upload.

10. **Check it** with `docs/quality.md`: frames at every chapter, callouts on their targets, captions against the
    voice, loudness. Then have a fresh reader who sees only the finished script and written guide say whether they
    could do the work afterwards; a no goes back to the script. For a published site, deploy through the project's own
    deploy path from a commit on the main branch, so the next deploy keeps the page.

11. **Leave it maintainable.** Write the project's runbook (the standing update rule, where everything lives, what's
    live now, recipes for common changes, recovery, QA). Add the standing rule to the project's CLAUDE.md: a change to
    a page with a guide updates its guide and video in the same work. Put a README in the media folder.
</instructions>

<output>
For each page: a video (title card, flow diagram, chapters with lower-third titles, callouts on every control named,
lower thirds for the rules, captions, voice unless captions-only) with its caption file, and a written guide. In the
project: `guides-studio/` with `guides.config.json` and `content/<page>.{json,md}`; a runbook; the CLAUDE.md rule. In
the media folder: voice, captures, graphics, renders and `EDIT-LOG.md` per page. A short report to the person: what
was made with lengths, where the files are, what filming created and how it was cleaned up, anything the mapping
found that the app gets wrong, and anything that went wrong on the way.
</output>

<example>
A beat that works: the viewer hears "To send one email, press Send on its card", the cursor reaches Send on the word
"Send", a ring and a label reading "Send one" appear on it, and the next line says "Send all doesn't ask you to
confirm, so read the stack first" while a second label marks Send all with "No confirm step: read the stack first".

A beat that doesn't: "This is where you can manage your outreach efficiently" over a still screen. It names nothing
on screen, gives the viewer nothing to do, and leaves out the one thing that can't be undone.
</example>
