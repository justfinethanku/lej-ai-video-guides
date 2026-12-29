# LEJ AI Video Guides

Narrated video guides for your web app, made from a script and re-made when the app changes. The default setup is free:
filming with Playwright, graphics with Remotion (see its [licence](#licences)), a voice that runs on your own CPU, and
an FFmpeg edit. Finished files land in a folder. Nothing is uploaded.

For each page of your app you get:

- **A narrated, captioned video** filmed on the live app: a title card, a diagram of how the page works, then the page
  in use with a cursor, callouts on every control the narration names, lower thirds for the rules worth remembering,
  chapter titles, and your own music bed if you add one. The narration and the screen stay in sync because every click is timed to the word
  that names it.
- **A written guide** with every button, step and trap, illustrated with stills and short silent clips cut from the
  finished video.
- **Optionally, a real edit** in DaVinci Resolve Studio (paid): one timeline per page per version, every title,
  callout and clip on its own track, exported as DRT, FCPXML, OTIO and EDL.

The whole thing is driven by one script file per page. Change a line, and only that line is re-voiced (ElevenLabs also
re-voices the lines next to it); refilm one beat, and only that beat is refilmed; rebuild, and the video and the written
guide's pictures follow.

## Make your first video

Needs macOS on Apple silicon, or Linux (x86_64 or ARM64; the commands below are for Ubuntu 24.04). Windows and Intel
Macs are not supported. Allow about 2 GB of disk and an internet connection for the downloads.

**1. Install the tools.**

macOS, with [Homebrew](https://brew.sh):

```bash
brew install git ffmpeg node@22 python
export PATH="$(brew --prefix node@22)/bin:$PATH"
```

That `export` lasts for this terminal only. To keep it for new ones (zsh, the macOS default):

```bash
echo "export PATH=\"$(brew --prefix node@22)/bin:\$PATH\"" >> ~/.zshrc
```

Ubuntu 24.04:

```bash
sudo apt-get update
sudo apt-get install -y git curl ca-certificates ffmpeg python3
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

**2. Clone and install.**

```bash
git clone https://github.com/justfinethanku/lej-ai-video-guides.git
cd lej-ai-video-guides
npx --yes pnpm@10.33.2 install --frozen-lockfile
npx playwright-core install --with-deps chromium
```

**3. Make the demo video.**

```bash
npm run first-video
```

This voices, films, draws and edits a two-minute guide to **Relay Desk**, the small made-up support app in
`demo-app/`. Allow about 11 minutes: that is what it took on GitHub's Linux and macOS runners (on a 20-core ARM box,
clone to finished video took 6.7 minutes). The first run also downloads the voice model (about 330 MB) and Remotion's
own headless browser. It ends
by printing where the video and its caption file are: `~/guide-videos/relay-desk/requests/renders/`.

While the config still points at the bundled demo, run `npm run make -- queue` for a short guide to filtering
requests. [Its script](content/queue.json) uses a tight zoom across the wide table, a cursor drawn after filming,
sentence captions and two cards. See [Short guides](docs/script-format.md#short-guides) for the options.

## Your own app

`npm run first-video` is for the demo only and refuses to run once the config points elsewhere.

1. Edit `guides.config.json` (the first run creates it): `product`, `site` (your app's URL), `brand` colours and logo
   (put the image in `public/`), and `media` (the output folder). **Delete `serveDir`**, or filming keeps serving the
   demo instead of your site.
2. If your app needs a sign-in, set `"session": {"from": "chrome"}`, run `npm run chrome` (needs Google Chrome), and
   sign in to your app in the window that opens. Filming borrows that profile's cookies; it never types a password.
3. Map a page before you write about it: every control with its exact label, what it does, what can't be undone and
   what costs money. `npm run look /your/page` takes a screenshot at filming size.
4. Write `content/<page>.json` ([format](docs/script-format.md); copy `content/requests.json`) and, for the written
   guide, `content/<page>.md`.
5. Run `npm run make <page>`. Each run writes the next version; unchanged narration is not re-voiced.

Filming clicks whatever the script says to click, on the real app. Use a demo account, or know what each click does.

Single steps, when you only need to redo one: `npm run voice <page> [beat...]`, `npm run film <page> [beat...]`,
`npm run graphics <page> [beat...]`, `npm run edit <page>`. `npm run doctor` checks the setup.

For a standalone sharp 2x capture of any live page (for example on DGX Spark without a full guide script):

```bash
npm run capture-spark -- --url http://127.0.0.1:4400/ --out take.mp4 --sample-frame sample.jpg --steps '[{"scrollTo":320},{"click":"#submit"}]'
```

`capture-spark` launches headless Chromium with `--force-device-scale-factor=2` and `viewport: null`, records JPEG frames through CDP `Page.screencastFrame`, scrolls with `behavior: "instant"`, and validates that every click lands strictly inside the visible recorded frame before keeping the take.

## Choices

| Setting in `guides.config.json` | Default | Other choices |
| --- | --- | --- |
| `voice.engine` | `"local"`: Kokoro-82M on your CPU, English. `voice.name` is `af_heart` or `am_michael`; `voice.speed`; `voice.pronounce` maps a word to how to say it, e.g. `{"Kubernetes": "koober netties"}`. | `"none"`: captions only, no narration. `"elevenlabs"`: your own account; set `voice.id`, `voice.model` and `ELEVENLABS_API_KEY` in the environment or `.env` (paid). |
| `edit.captions` | `true`: burned into the picture, and written as `.vtt`. | `false`: the `.vtt` file only. |
| `music` | `null`: no music. None ships with this repo. | `{"file": "music/bed.mp3", "db": -24}`: a track you have the rights to, under `media`. `npm run music` generates one with your ElevenLabs key (paid). |

Captions move to the top of the picture on a beat that points at something near the bottom; a beat can also say
`"captions": "top"` or `"bottom"`.

## The written guide, and publishing (both optional)

`npm run publish <page> <version>` cuts the written guide's pictures and clips from the finished video into
`<media>/<page>/site/v<version>/`, with `guide.json` and `body.md`, for any site or CMS. It uploads nothing unless you
set `"publish": {"type": "supabase", ...}`; see [publishing](docs/publishing.md) and [site-example/](site-example/).

## DaVinci Resolve instead of FFmpeg

With DaVinci Resolve Studio (the paid version; the free one has no external scripting) open and **Preferences > System >
General > External scripting using: Local**, run the voice, film and graphics steps, then `npm run cut <page> <version>`.
`npm run doctor -- --resolve` checks the connection. Details: [docs/resolve.md](docs/resolve.md).

## How it works

| Step | Tool | What happens |
| --- | --- | --- |
| Script | `content/<page>.json` | Beats: what is said, what is shown, which words trigger which clicks, callouts, lower thirds, zooms and chapters. |
| Voice | Kokoro-82M (or ElevenLabs, or silence) | One WAV per beat with word timings, levelled to -16 LUFS. |
| Film | Playwright + Chromium | A headless browser at 2x films each beat, arriving on each control as its name is spoken, and records every element's box. |
| Graphics | Remotion | Title card, flow diagrams and callouts in your brand, placed from the recorded boxes. |
| Edit | FFmpeg (or Resolve) | Picture, zooms, callouts, lower thirds, captions, voice and music into a 1080p H.264 file; checks every zoom in the result. |

More: [docs/architecture.md](docs/architecture.md), [docs/setup.md](docs/setup.md) (requirements and recovery),
[docs/quality.md](docs/quality.md) (checking a guide), [docs/runbook.md](docs/runbook.md) (the whole process).

## With Claude Code

[skill/SKILL.md](skill/SKILL.md) is a Claude Code skill that runs this whole process: copy the `skill/` folder to
`~/.claude/skills/app-guide-videos/` and ask for "a video guide for each page".

## Licences

This repo is MIT. Made by [Jonathan Edwards](https://limitededitionjonathan.com).

**Remotion is not MIT, and a company may need to pay for it.** It draws the title cards, diagrams, callouts, lower
thirds and captions. It is free for individuals and for companies of up to three people (contractors count); larger
companies need a company licence, and automated rendering is priced separately. Read the official pages before you use
this commercially: [licence](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md),
[FAQ](https://www.remotion.dev/docs/license/faq), [pricing](https://www.remotion.dev/docs/license/pricing),
[5.0 changes](https://www.remotion.dev/docs/license/5-0-changes).

What the default setup also downloads or uses:

| Part | Licence |
| --- | --- |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) voice model and voices ([ONNX export](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped)) | Apache-2.0 |
| ONNX Runtime (`onnxruntime-node`) | MIT |
| [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict) (`cmu-pronouncing-dictionary`) | BSD-style (dictionary), ISC (package) |
| Playwright | Apache-2.0 |
| Inter font (loaded from Google Fonts at render time) | SIL OFL 1.1 |
| FFmpeg, installed by you and run as a separate program | LGPL/GPL, per your build |

No phonemizer such as eSpeak NG (GPL) is used: words are looked up in the dictionary, and a word it does not know is
spelled out, with a warning that tells you to add it to `voice.pronounce`.
