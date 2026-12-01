# TIDAL for Samsung Tizen (TizenBrew module)

A TizenBrew **site-modification module** ("mods"): TizenBrew opens the TIDAL web player
(`https://listen.tidal.com/`) and injects `mods/tidal.js`, which adds what the web player lacks on a TV:
D-pad navigation, media keys, colour-key shortcuts and a diagnostics overlay.

> Status: **v0.1.0, untested on a real TV.** Everything marked UNVERIFIED below was written from
> memory. Use the BLUE-key diagnostics to confirm it on your TV and adjust `CONFIG` in `mods/tidal.js`.

## Files

| File | Role |
|---|---|
| `package.json` | TizenBrew manifest: `packageType: "mods"`, `appName`, `websiteURL`, `main`, `keys` |
| `mods/tidal.js` | Script injected into the TIDAL web page (ES5, no build step) |

## Install

### Prerequisites
- Samsung TV on Tizen 3.0+ with **TizenBrew already installed** (TVs from 2024 / Tizen 8+ may need TizenBrew rebuilt from source).
- A TIDAL subscription.

### Route A - GitHub module (recommended)
1. Create a GitHub repository (e.g. `tidal-tizenbrew`) and push these files at the **repo root**.
2. Create a tag/release (e.g. `git tag v0.1.0 && git push --tags`). TizenBrew loads GitHub modules from a tag.
3. On the TV, open TizenBrew > Module Manager (GREEN button) > add the GitHub module `<your-user>/tidal-tizenbrew`.
4. Launch **TIDAL** from the TizenBrew module list.

### Route B - npm
1. Rename the package in `package.json` (e.g. `@your-scope/tidal-tizenbrew`), then `npm publish`.
2. TizenBrew > Module Manager > add the NPM module with that name.

### Route C - local network development
Not verified for `mods` modules. TizenBrew's own tooling includes a development server
(`@tizenbrew-kit/cli`); I have not checked its commands. Check its documentation before relying on it.

## Remote control

| Key | Action |
|---|---|
| D-pad | Move focus (nearest element in that direction; scrolls when nothing is left) |
| OK / Enter | Click the focused element (opens the TV keyboard in text fields) |
| Back | Close dialog (if found) > browser back > exit TizenBrew at home |
| Play / Pause / Stop / Play-Pause | Control playback |
| Next / Previous track | Click the player's next / previous button |
| FF / REW | Seek +/- 10 s |
| RED | Go to TIDAL home |
| GREEN | Focus the search field |
| YELLOW | Cycle zoom 100% > 125% > 150% (experimental, remembered) |
| BLUE | Toggle the diagnostics overlay |

## Unverified assumptions (check these first)

1. **The TIDAL web player may not run at all** on your TV's browser engine. Older Tizen TVs use an old Chromium
   (Chrome 47-69 for Tizen 3.0-6.5, per the TizenPortal project). Unknown until tested.
2. **Control selectors** (`data-test="play"`, `aria-label="Next"`, ...) are guesses. If the BLUE overlay says
   `not found`, inspect the page on a desktop browser and edit `CONFIG.ui`.
3. **Remote key codes** (e.g. 10252 play/pause, 10009 back) are from memory. The overlay prints the real
   `keyCode` of every key you press.
4. **Hi-Res / DRM playback** depends on the TV browser's Widevine support. Unknown.
5. **Back at "home"** only exits if the URL equals `homeUrl` exactly; adjust if TIDAL redirects.

## Troubleshooting

- *Nothing is focusable / focus jumps oddly*: set `pointerScan` to `false`, or add selectors to `CONFIG.focusable`.
- *Laggy navigation*: set `pointerScan` to `false` (it scans many elements on each key press).
- *Layout broken after YELLOW*: cycle back to 100%; CSS `zoom` can misbehave on old engines.
- *Keys not received*: check that the key names in `package.json` > `keys` are accepted by your TizenBrew version.

## Notes

- This module only wraps the official TIDAL web player. It does not touch authentication, DRM or streams.
- Use it with your own subscription and in line with TIDAL's terms of service.
- Not affiliated with TIDAL, Samsung or TizenBrew.
- 
