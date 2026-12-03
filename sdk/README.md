# emberkit

Turn any web game into a couch-multiplayer game. The game runs on the big screen, everyone joins by scanning a QR code, and their phones become the controllers.

You bring the game. emberkit supplies everything around it:

- a room relay;
- the lobby, with a QR code, a rules card and a live, labelled preview of the remote;
- a settings popover and a leaderboard;
- the phone shell: join, callsign, Start/Pause, landscape mode and haptics;
- **RemoteKit**, a box of chunky, skeuomorphic phone controls.

![The big screen: QR code and rules](https://emberkit.shuvam.xyz/assets/shots/host-intro.png)

## Quick start

```sh
npm install
npm start
```

1. Open `http://localhost:3000` on the big screen.
2. Scan the QR code with a phone on the same Wi-Fi. You can also open `/remote?room=CODE` yourself.
3. Pick a callsign and press **Start**.

The example game, *Orb Dash*, is about 200 lines in `public/`. Replace it with yours.

| Env var | Default | |
| --- | --- | --- |
| `PORT` | `3000` | |
| `MAX_PLAYERS` | `8` | Phones per room |
| `GAME_DIR` | `public` | Where the game lives (e.g. `dist` for a bundled build) |

## Plug in your game

Ask an agent: *"Plug the game in `<folder>` into emberkit following AGENTS.md."* [AGENTS.md](AGENTS.md) is written so that one prompt does the job:

1. Find every control trigger in the game.
2. Write them into one table.
3. Hook the table up to both the big screen and the phone.
4. Verify the result.

By hand, it's the same four steps:

**1. Put the game in `public/`** as `index.html` plus its assets.

**2. List its controls once**, in `public/controls.js`:

```js
window.CONTROLS = Console.defineControls({
  move: { type: 'dpad', axes: 'x', keys: { left: 'ArrowLeft', right: 'ArrowRight' } },
  fire: { type: 'hold', key: ' ', label: 'Fire', icon: 'crosshairs', tone: 'red' },
  jump: { type: 'tap', key: 'ArrowUp', label: 'Jump', icon: 'arrow-up', tone: 'green' },
});
```

**3. Big screen** (`index.html`). The hook presses the game's own keys, so a keyboard game needs no changes:

```html
<link rel="stylesheet" href="/sdk/console.css" />
<link rel="stylesheet" href="/sdk/host.css" />
<script src="/sdk/identity.js"></script>
<script src="/sdk/foley.js"></script>
<script src="/sdk/host.js"></script>
<script src="/sdk/controls.js"></script>
<script src="/controls.js"></script>
<script>
  const host = Console.host({ title: 'My Game', rules: { goal: 'Get the most points.' } });
  Console.controlHook(host, CONTROLS);                       // or { mode: 'player', jump: (player) => … } for N avatars
  host.on('start', () => Game.start());
  Game.onGameOver = () => host.end();
</script>
```

**4. Phone** (`remote.html`):

```html
<link rel="stylesheet" href="/sdk/console.css" />
<link rel="stylesheet" href="/sdk/remote.css" />
<link rel="stylesheet" href="/sdk/remotekit/remotekit.css" />
<div id="controls"></div>
<script src="/sdk/identity.js"></script>
<script src="/sdk/remote.js"></script>
<script src="/sdk/controls.js"></script>
<script src="/sdk/remotekit/remotekit.js"></script>
<script src="/controls.js"></script>
<script>
  const remote = Console.remote({ title: 'My Game' });
  RemoteKit(remote).auto(CONTROLS);
</script>
```

For true multiplayer, use `mode: 'player'`. Each phone becomes a `player` with its own `input`, colour, name and leaderboard row; spawn an avatar per player on `host.on('join')`. See [AGENTS.md](AGENTS.md) for the full API, game-flow hooks, the phone HUD (`host.setState`) and the protocol.

## What you get

### On the big screen

| | |
| --- | --- |
| ![Rules → Remote: the live remote with labelled controls](https://emberkit.shuvam.xyz/assets/shots/remote-guide.png) | **Rules card with a Remote tab.** It embeds the real remote, scaled into a phone frame, with leader lines to every control and a portrait/landscape flip. The labels come from each control's `guide` text, so you never maintain this by hand. |
| ![Leaderboard](https://emberkit.shuvam.xyz/assets/shots/host-leaderboard.png) | **Leaderboard.** You declare the columns, and it ranks by the first one. It shows a live, paused or over status, keeps players who left, and can be opened from any phone while the game is paused or over. |
| ![Settings popover](https://emberkit.shuvam.xyz/assets/shots/host-settings.png) | **Settings popover.** Shows the room, the players (as glyph avatars) and ping, plus your own toggles and image carousels. Carousels are mirrored into every phone's settings drawer, so players can pick the level from their phone. |

The top-right buttons (rules, QR, settings) and every "selected" state take their colours from one theme: `host.setTheme({ start, end, shadow })`. The QR code itself is themeable too: `host.setTheme({ qrDark: '#000000e6', qrLight: '#ff3ca8' })`. The chrome's clicks are synthesised foley (paper, camera shutter, ratchet, split-flap), and players can switch them off in settings.

### On the phone

| Callsign | Controls | Game over |
| --- | --- | --- |
| ![Callsign screen](https://emberkit.shuvam.xyz/assets/shots/remote-callsign.png) | ![Portrait remote](https://emberkit.shuvam.xyz/assets/shots/layout-portrait.png) | ![Result card](https://emberkit.shuvam.xyz/assets/shots/remote-over.png) |

- **Joining:** the phone joins by room code with an auto-fill from the QR code. A friendly error shake covers a wrong code or a full room, and a dropped phone gets its seat back.
- **Identity:** players pick a callsign (with a 3D dice roll for suggestions) and one of 24 glyphs. Their colour is assigned by seat.
- **Controls:** Start / Pause / Resume / Play again, synced across every phone. The leaderboard trophy appears while paused or over.
- **Layout:** a rotate button switches to a two-handed landscape layout (real orientation lock on Android, a CSS rotation elsewhere), with a left-handed mirror.
- **Feedback from the game:** `host.toast()`, `host.buzz()`, full-screen overlays with countdowns (`host.overlay()`), and a per-player result card at game over.

### RemoteKit

![RemoteKit showcase](https://emberkit.shuvam.xyz/assets/shots/showcase.png)

RemoteKit covers buttons in 11 tones, hold/tap/toggle modes, a two-way or cross d-pad, A/B/X/Y face buttons, an elastic joystick and trackpad, recharging ability tiles, meters, stats cards, flat faders and tilt steering. Every control squashes, flashes and gives a haptic tick: the Vibration API on Android, and a system tick on iOS 18+.

Docs with a screenshot of every control are in [sdk/remotekit/README.md](sdk/remotekit/README.md). The live gallery is `accessories/remotekit.html` on the emberkit site, next to this folder in the repository.

## Layout

```
server.js               room relay + static server (game-agnostic)
sdk/                    the infrastructure, served at /sdk
  host.js host.css      big-screen chrome, players, phases, leaderboard, state push, keyboard bridge
  remote.js remote.css  phone shell
  controls.js           one controls table → big-screen hook + phone layout
  console.css           shared tokens and components
  identity.js           callsigns, glyphs, player colours
  foley.js              UI sounds
  remotekit/            phone controls and their docs
public/                 your game (the example: Orb Dash)
  index.html game.js    big screen
  remote.html           phone
AGENTS.md               step-by-step guide for agents plugging in a game
```