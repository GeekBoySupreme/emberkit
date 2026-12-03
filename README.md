<img src="emberkit.svg" alt="emberkit" width="120" height="120" />

# emberkit

Turn any web game into a couch-multiplayer game. The game runs on a big screen, and everyone joins by scanning a QR code; their phones become the controllers.

**Live site, with the full guide and the RemoteKit gallery: [emberkit.shuvam.xyz](https://emberkit.shuvam.xyz)**

## What's in this repository

| Folder | What it is |
| --- | --- |
| [`sdk/`](sdk) | **The SDK.** A runnable Node project: the room relay (`server.js`), the infrastructure (`sdk/sdk/`: big-screen chrome, phone shell, control hook, RemoteKit), an example game in `public/`, and the docs, including [`AGENTS.md`](sdk/AGENTS.md) for plugging in a game with one prompt. This is the folder the site's **Download** button gives you as `sdk.zip`. |
| [`accessories/`](accessories) | **The website.** A static showcase and docs site: `index.html` covers the whole SDK, and `remotekit.html` is the live RemoteKit gallery. It can be served as-is from any static host. |
| `.backup/` | The original *Pew Pew Galaxy* game that the SDK was extracted from. |

The infrastructure folder inside `sdk/` is also called `sdk/`, because it's served at the `/sdk/...` URLs that every game page loads. Paths in the SDK's own docs are relative to `sdk/`.

## Run the SDK

```sh
cd sdk
npm install
npm start
```

1. Open `http://localhost:3000` on the big screen.
2. Scan the QR code with phones on the same Wi-Fi.
3. Press **Start**.

[`sdk/README.md`](sdk/README.md) covers plugging in your own game, and [`sdk/AGENTS.md`](sdk/AGENTS.md) is the guide for coding agents.

## Build and preview the site

Some of `accessories/` is generated from `sdk/`, so the site can't drift from the SDK:

| Generated file | Contents |
| --- | --- |
| `vendor/` | The SDK runtime files the pages load |
| `sdk.zip` and `sdk.zip.json` | The download and its size |

Rebuild it after changing anything in `sdk/`, then serve the folder with any static server:

```sh
node accessories/build.js
python3 -m http.server 8080 -d accessories    # http://localhost:8080
```

`index.html`, `remotekit.html`, `site.css`, `site.js`, `assets/starry-night.svg` and `assets/emberkit.svg` (a copy of the root `emberkit.svg`) are hand-written.

The screenshots live only in `accessories/assets/shots/`, not in the SDK, which keeps `sdk.zip` small. The site and the SDK's READMEs load them from `https://emberkit.shuvam.xyz/assets/shots/`, and the site shows a placeholder for any that fail to load. To add or replace a screenshot, put it in that folder and deploy the site. Both pages load `navigation.js` from shuvam.xyz for the heading navigation on the right edge.

---

Made by Shuvam Manna · [@shuvam360](https://twitter.com/shuvam360)
