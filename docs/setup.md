# Set up the guide studio

Use this guide to install the kit, verify its local tools and identify the prerequisites for making a video.
Run commands from the repository root. The install commands are in the
[README](../README.md#make-your-first-video).

## Prerequisites

- macOS on Apple silicon, or Linux x86_64 or ARM64. Intel Macs have no local voice (ONNX Runtime ships no binary for
  them); Windows is untested.
- Node 20 or newer with `npx`, Python 3, and FFmpeg 5 or newer with `libx264` and the `perspective` filter (the Ubuntu
  24.04 and Homebrew packages have both).
- A writable media folder outside git (`media` in `guides.config.json`).
- Internet access for the installs, the voice model (first use, cached in `~/.cache/lej-guides`, or `GUIDES_CACHE`),
  Remotion's browser and the Inter font at render time.
- Only for the paid options: an ElevenLabs key, or DaVinci Resolve Studio with external scripting set to **Local**.

The default config uses `demo-app/` through `serveDir`, `session.from: "none"`, the local voice, the FFmpeg edit, no
music and no publishing. It needs no account or key.

## Verify the installation

After copying the example config and installing dependencies, run the offline checks:

```bash
npm test
npx tsc --noEmit
```

Both commands should exit zero. The tests cover serving, narration recovery, edit planning, publication metadata
and upload transport with synthetic inputs. They do not prove live capture, provider access or Resolve rendering.
TypeScript checks `src/`; it needs `guides.config.json` because the theme imports it. It does not check
`site-example/`, which belongs in a separate Next.js application.

Start the included demo's HTTP server if you want to inspect its files independently of filming:

```bash
npm run demo
```

In another terminal, check the response:

```bash
curl --fail http://127.0.0.1:4400/
```

Expect HTML containing `Relay Desk`. Stop the server with Ctrl+C. Filming with `serveDir` does not need this server;
`npm run look /` and `npm run film requests` read the static files through browser interception.

Run the kit's prerequisites checker:

```bash
npm run doctor
```

Expect a line for each tool and prerequisite. Exit 1 means at least one failed check. `--resolve` adds the Resolve
connection check. With no config, the command stops at the config-loading error before printing
the checklist. Copy `guides.config.example.json` first.

The doctor's media line only prints the configured path; verify that you can create a file there. Its Chromium
check uses the same executable as filming, checks that it exists, and launches and closes it headlessly with a
10-second launch timeout. Its voice request checks the voice endpoint,
not whether the configured synthesis model or Music API accepts a generation request. A successful checklist
therefore does not prove filming, graphics or editing will succeed.

## Configure credentials and paths

The defaults need no credentials. For ElevenLabs, provide the variable named by `voice.keyEnv` (default
`ELEVENLABS_API_KEY`) in the environment or in a `.env` next to the config.

Use an absolute path or `~/…` for `media`. `GUIDES_MEDIA` overrides it for Node stages and the Resolve builder;
`GUIDES_SITE` overrides the Node filming URL. The Node stages and the FFmpeg edit read them from `.env` too; the Python
Resolve builder does not, so for it put them in the launching shell environment. Keep the same media root for every
stage in a run.

For your live app, remove `serveDir` from the example config. Otherwise the browser continues intercepting the
configured site's requests and serving the local demo. Set `site`, and for cookie-based authentication set
`session.from: "chrome"`. Cookies are taken for the site's hostname; set `session.host` only if the app keeps its
session cookie on another one. On a supported machine, `npm run chrome` opens the
separate profile in `~/.guides-chrome`; sign in there. Capture copies cookies in memory. It does not copy local
storage or IndexedDB, so applications that store authentication only there need a different session integration.

Music is off by default. To add a track you have the rights to, set `"music": {"file": "music/bed.mp3", "db": -24}`
and put the file under the media folder. `npm run music` generates one with your paid ElevenLabs key and overwrites
that path.

## Platform limits

`npm run first-video` is run from a fresh checkout on Ubuntu and macOS by
[the workflow](../.github/workflows/stranger-install.yml) on pushes to `main` and `lab/stranger-install`. **Windows is untested
and unsupported.** `npm run chrome` needs Google Chrome. Signing in through your own Chrome, DaVinci Resolve,
ElevenLabs and Supabase uploads are not covered by that run.

## Recover a failed stage

- **Missing config or TypeScript cannot resolve the config:** copy the example config, then fill in your paths.
- **Doctor reports missing key:** check the variable name in `voice.keyEnv` and supply it in the process environment.
- **Browser missing or launch fails:** run `npx playwright-core install chromium` with the same
  `PLAYWRIGHT_BROWSERS_PATH` used for filming, then rerun `npm run doctor`. Check the reported path and launch
  error; an unrelated cached revision does not satisfy the installed Playwright.
- **Music missing:** supply the configured file or set `"music": null`.
- **A word is mispronounced:** add it to `voice.pronounce` and rerun `voice`, then film, graphics and edit.
- **Resolve module import or connection fails:** open Studio, enable Local scripting, and check that the Python used
  by `npm run cut` can import `DaVinciResolveScript` from the installed scripting modules. See
  [Resolve recovery and rendering traps](resolve.md).
- **A media stage fails:** retain the last successful output and rerun that stage with the same media root.
  `voice`, `film` and `graphics` accept beat IDs after the page slug to select beats. Film and graphics rebuild the
  selected beats; narration skips complete matching takes. The edit stops if a beat's film or graphics are older than what
  they were made from, and prints the commands to run. Use a new cut version after changing inputs so older
  timelines remain available. See [file contracts and version limits](architecture.md#render-plan-contract).
- **Publishing fails:** fix the missing render, plan, written guide or output access, then rerun
  `npm run publish requests 1` (replace the page and version for your guide). Folder mode writes to
  `<media>/requests/site/v1/`; it does not deploy a site. Remote publishing setup is in [publishing](publishing.md).
