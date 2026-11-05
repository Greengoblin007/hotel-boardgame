# Hotel

A free, unofficial browser remake of the 1986 board game **Hotel** (MB): buy land, build hotels, sell
entrances and hope your rivals stay at your place.

### ▶ Play now: **[hotel-boardgame.net](https://hotel-boardgame.net)**

No sign-up, no ads. Works on desktop and mobile.

- **Local**: everyone on the same screen, with optional AI opponents.
- **Online**: each player in their own browser, joining with a room code or QR.
- Text chat and voice chat (WebRTC) in online rooms.
- Six languages: English, Spanish, French, German, Italian and Portuguese.
- Hand-drawn board and buildings, background music, «Retro» and «CRT» screen modes.

> This is a fan project. It is not affiliated with, endorsed by or sponsored by Hasbro or Milton Bradley.
> «Hotel» and the original game belong to their respective owners.

---

## 🎨 Help wanted: missing hotel artwork

Most hotels on the board already have their own illustration, but some still show a **flat coloured block**
as a placeholder. If you draw (by hand, digitally or with AI tools), this is the best way to help:

| Hotel | What's missing | Kit |
|---|---|---|
| **Royal** | All 4 buildings (main building + 3 identical towers) | [`art/royal_kit/`](art/royal_kit/) |
| **Safari** | The hut on plot 3 | [`art/safari_kit/`](art/safari_kit/) |
| **Taj Mahal** | Better side wings (the current ones are provisional) | [`art/tajmahal_kit/`](art/tajmahal_kit/) |

Each kit has a style reference sheet (`1_estilo.png`), a map of the plots (`2_parcelas_*.png`) and an exact
footprint template for every building. The kit notes (`LEEME.md`) are in Spanish but include ready-to-use
English prompts. In short:

- Match the style of the existing buildings: clean dark ink outlines, soft painted shading, light from the top-left.
- Same high three-quarter camera as the other buildings; the base must match the template's footprint.
- Keep the roof below the red dashed line (tall buildings would cover the board squares).
- A plain white background is fine; it will be removed.

Open an issue or pull request with your drawing, or email it to **info@hotel-boardgame.net**. You'll be credited
in the game.

Code is welcome too: bug fixes, translations, accessibility, smarter AI…

---

## Run your own server

You need **Node.js 20 or newer** (and Python 3 with Pillow only if you want to regenerate art).

### 1. Try it locally

```bash
git clone https://github.com/Greengoblin007/hotel-boardgame.git
cd hotel-boardgame
npm install
./start.sh
```

Open <http://localhost:5173>. `start.sh` builds the web and also starts the online room server on port 3000,
so you can create an online room and join it from a second browser tab.

Other useful commands:

```bash
npm test            # game engine tests
npm run dev         # web only, with hot reload (online mode needs `npm run server` too)
```

### 2. Production server

```bash
npm run build       # builds the web into dist/
npm run server      # serves dist/ and the online rooms on http://127.0.0.1:3000
```

By default the server only listens on `127.0.0.1`, which is what you want behind a tunnel or reverse proxy.
To let phones and computers **on your home network** join (they get a QR code in the lobby), listen on every
interface instead:

```bash
HOST=0.0.0.0 npm run server
```

> Voice chat only works over **HTTPS** (or `localhost`): browsers block the microphone on plain
> `http://192.168.…` addresses. Everything else works on the local network; for voice, use a tunnel (step 3).

### 3. Publish it on the internet with a Cloudflare Tunnel (free HTTPS, no open ports)

Install `cloudflared` ([downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/),
or `brew install cloudflared` on macOS).

**Quick tunnel** (random `*.trycloudflare.com` URL, no account, changes every time it restarts):

```bash
cloudflared tunnel --url http://localhost:3000
```

**Named tunnel with your own domain** (permanent URL):

1. Add your domain to Cloudflare (free plan is enough).
2. In the Cloudflare dashboard go to **Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
   Give it a name and copy the **token** it shows.
3. In the tunnel's **Public hostnames / Routes**, add your hostname (e.g. `hotel.example.com`) pointing to
   the service `http://localhost:3000`.
4. Save the token where git will never see it, and run the tunnel:

   ```bash
   mkdir -p data && echo 'PASTE_THE_TOKEN' > data/tunnel-token && chmod 600 data/tunnel-token
   cloudflared tunnel --no-autoupdate run --token-file data/tunnel-token
   ```

Recommended Cloudflare settings: *SSL/TLS → Edge Certificates → Always Use HTTPS* on, minimum TLS 1.2.
WebSockets are enabled by default.

The server reads the player's real IP from Cloudflare's `CF-Connecting-IP` header (only when the connection comes
from the same machine, so it can't be spoofed). Rate limits work without extra configuration.

### 4. Voice chat that always connects (optional TURN server)

Voice goes directly between browsers. With the built-in public STUN server it connects on most networks, but some
mobile networks and strict routers need a **TURN** relay. The server supports Cloudflare's TURN service
(generous free tier):

1. In the Cloudflare dashboard go to **Realtime → TURN Server → Create**.
2. Copy the **Turn Token ID** and the **API Token**.
3. Save them in `data/turn.json` (git-ignored):

   ```json
   { "keyId": "YOUR_TURN_TOKEN_ID", "apiToken": "YOUR_API_TOKEN" }
   ```

   or pass them as environment variables `HOTEL_TURN_KEY_ID` and `HOTEL_TURN_API_TOKEN`.
4. Restart the server. The keys never leave the server: each player receives temporary credentials that expire
   after a day. If the server logs `No se pudieron pedir las credenciales TURN`, the keys are wrong.

### 5. Keep it running with pm2

```bash
npm install -g pm2
cp ecosystem.config.example.cjs ecosystem.config.cjs   # edit it if needed (it's git-ignored)
npm run build
pm2 start ecosystem.config.cjs && pm2 save
pm2 startup                                            # start on boot; follow the command it prints
```

It runs the game server and the named tunnel from step 3 (remove the `hotel-tunnel` block if you don't use one).
After pulling new code: `npm run build` updates the web at once; server changes need `pm2 restart hotel-server`.

### Alternative: Docker

Builds everything from source; works on amd64, arm64 and Raspberry Pi (armv7).

```bash
docker compose -f docker/compose.yaml up -d --build
```

The container is published on `127.0.0.1:3000` only. Put the Cloudflare Tunnel (step 3) or a reverse proxy in
front of it. Because connections then reach the container from Docker's network instead of from loopback, set
`HOTEL_TRUST_PROXY: "1"` in [`docker/compose.yaml`](docker/compose.yaml) so rate limits use the real player IP
(only safe while the port isn't open to the internet). For TURN, create a `docker/.env` file (git-ignored) with
`HOTEL_TURN_KEY_ID=…` and `HOTEL_TURN_API_TOKEN=…`.

### Configuration reference

Everything is optional. Runtime files live in `data/`, which is created automatically and **git-ignored: never
commit it**, it holds your keys, tunnel token, saved rooms and usage stats.

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Server port |
| `HOST` | `127.0.0.1` | Listen address; `0.0.0.0` for LAN play or Docker |
| `HOTEL_TRUST_PROXY` | `0` | `1` = trust the last `X-Forwarded-For` (own reverse proxy, port not public) |
| `HOTEL_TURN_KEY_ID`, `HOTEL_TURN_API_TOKEN` | – | Cloudflare TURN keys (or `data/turn.json`) |
| `HOTEL_LAN` | – | `0` hides the LAN QR invite (set in Docker, where container IPs are useless) |
| `data/rooms.json` | – | Online rooms, saved so a restart doesn't end the games |
| `data/stats.json` | – | Anonymous usage counters (numbers only; never shown on the site) |
| `data/lockdown` | – | `touch data/lockdown` blocks new players at once; `echo rooms > data/lockdown` also blocks new rooms. Delete it to reopen |

### Running it under your own domain

- `public/robots.txt`, `public/sitemap.xml` and the `og:` tags in `index.html` point to hotel-boardgame.net:
  change them to your domain.
- The **CRT** screen mode uses a Chrome origin trial whose token in `index.html` only works on
  hotel-boardgame.net. Get your own at <https://developer.chrome.com/origintrials> (feature *HTML-in-Canvas*) or
  leave it: without a valid token the CRT option simply doesn't appear.

## Project layout

- `src/game/` – pure game engine (`state + apply(action)`), hotel and board data, AI, translations. Tested with Vitest.
- `src/ui/` – React interface.
- `server/` – WebSocket room server; also serves the built web.
- `public/` – board, sprites, fonts and music as served to the browser.
- `art/`, `cards/`, `logos/`, `buildings/`, `parterre/`, `money/` – source artwork.
  `npm run sprites` regenerates the reduced versions in `public/sprites/`.
- `art/whole.xcf` – the whole board in layers. After editing it run `npm run import-xcf` (needs GIMP 3); it exports
  `public/board.webp` and every `building_*` / `parterre_*` layer as a sprite placed via `src/game/layout.json`.
- `scripts/` – art pipeline (sprites, entrance detection, i18n checks).

**Translations:** strings are written as `tr(spanish, english)`; the other languages live in `src/game/locales/`,
keyed by the Spanish text. `node scripts/i18n_keys.mjs --missing fr` lists what's missing.

## License

The **code** is MIT licensed (see [`LICENSE`](LICENSE)). The **artwork** may only be used to run this project or
non-commercial forks of it; the music (Pixabay) and fonts (SIL OFL) keep their own licenses. «Hotel» and the
original game belong to their respective owners.

## Rules (original MB rules)

- **Who starts**: everyone rolls; the highest roll starts (ties roll again).
- Each player starts with 12,000. Roll one die and move; two players never share a square (move on to the next free
  one). A 6 gives another turn.
- **Buying land**: buy one of the two plots next to your square. You may force-buy a rival's empty plot at half price.
- **Building permit**: ask to build one or more buildings and roll the coloured die: green = pay, **H** = free,
  **2** = double price, red = refused. Not on land bought that same turn.
- **Bank**: collect 2,000 each time you pass it.
- **Town hall**: when passing, buy one entrance for each hotel that has its main building.
- **Free entrance** and **free building** squares do what they say.
- **Leisure area**: once a hotel is complete, buy it on any of your turns, no permit needed.
- **Staying**: land on a rival's entrance and roll: nights × the price on the hotel card for its stars.
- **Debts**: if you can't pay, auction whole hotels. No money and no land left: you're out. Last player standing wins.

---

<details>
<summary>🇪🇸 En español</summary>

Remake no oficial y gratuito del juego de mesa **Hotel** (MB, 1986). Juega en
**[hotel-boardgame.net](https://hotel-boardgame.net)**, en local o en línea con código de sala.

**¿Dibujas?** Faltan los 4 edificios del **Royal**, la cabaña 3 del **Safari** y unas alas mejores para el
**Taj Mahal**. En `art/*_kit/` tienes la referencia de estilo, las plantillas y las instrucciones (`LEEME.md`).
Mándalo por issue, pull request o a info@hotel-boardgame.net.

</details>
