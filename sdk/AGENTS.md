# Agent guide: plug a game into emberkit

You are turning a web game into a couch-multiplayer game. The game runs on a big screen, each player uses their phone as the controller, and they join by scanning a QR code. Everything except the game already exists. Your job is to find the game's controls and hook them up.

A good result: the game runs with `npm start`, a phone scans the QR code, presses Start, and every control the game has is on the phone and works.

## What's already here (don't rewrite it)

| Path | What it is |
| --- | --- |
| `server.js` | A generic room relay. It serves `public/` (the game) and `/sdk`. The game never talks to it directly. |
| `sdk/host.js` | Big-screen chrome: QR card, Rules card (with a live, labelled remote preview), settings popover, leaderboard, player list, phase (lobby → running ⇄ paused → over), per-player state push. |
| `sdk/remote.js` | The phone shell: join screen, callsign + glyph picker, top bar, settings drawer, Start/Pause row, portrait/landscape, toasts, overlays, haptics. |
| `sdk/controls.js` | **The control hook.** One table of controls drives both the big screen and the phone. |
| `sdk/remotekit/` | Ready-made phone controls (buttons, d-pad, joystick, abilities, meters…). See `sdk/remotekit/README.md`. |
| `sdk/identity.js`, `sdk/foley.js` | Player names/glyphs/colours, and UI click sounds. |
| `sdk/*.css` | Styles with good defaults. Theme the big screen through `host.setTheme()` or the CSS custom properties in `sdk/console.css`. |
| `public/` | **The game lives here**: `index.html` (big screen), `remote.html` (phone), `controls.js`, plus the game's own assets. The current contents are an example (Orb Dash); replace them. |

Only edit `public/`. If the SDK genuinely can't do something, extend it in `sdk/` in the same style rather than working around it in the game.

## The recipe

### 1. Put the game in `public/`

Copy the game's files into `public/`, keeping its own structure. The page that runs the game becomes `public/index.html`. Run `npm install && npm start` and open `http://localhost:3000` to confirm it still plays with the keyboard before you change anything.

If the game uses a bundler (Vite, webpack…), build it and point the server at the output with `GAME_DIR=dist npm start`. Then put `remote.html` and `controls.js` in the bundler's static folder so they land in the output.

### 2. Find every control trigger

Search the game for every way a player affects it. Check all of these:

```sh
grep -rnE "addEventListener\(\s*['\"](keydown|keyup|keypress|mousedown|mouseup|mousemove|click|pointer(down|up|move)|touch(start|end|move)|wheel|gamepad(dis)?connected|contextmenu)" public/
grep -rnE "\.key\b|\.code\b|keyCode|which\b|getGamepads|requestPointerLock|onkey(down|up)|onclick|onmouse" public/
grep -rnE "keys?\[|pressed\[|isDown|keyState|input\.(left|right|up|down|fire|jump)" public/
```

The third search finds key-state maps that the game loop reads each frame. Also look for on-screen HTML buttons (`<button>`, menu clicks), and for "press any key / Enter / Space to start", pause (Escape, P) and restart (R).

Write down a trigger table. Keep it in your notes; it becomes `controls.js`:

| Trigger | Where | Kind | Key / handler | Becomes |
| --- | --- | --- | --- | --- |
| Move left/right | `game.js:212` keydown | held | ArrowLeft / ArrowRight (also A/D) | `dpad` (axes x) |
| Shoot | `game.js:230` | held | Space | `hold` |
| Jump | `game.js:241` | tap | ArrowUp | `tap` |
| Bomb (3s recharge) | `game.js:260` | tap | B | `tap` + `cooldown: 3000` |
| Aim with mouse | `game.js:300` mousemove | analog / position | – | `joystick` (player mode) |
| Start / pause / restart | `game.js:90` | system | Enter / P / R | the SDK's Start button (step 5) |

How to classify:

- **Held**: the game cares while the key is down (movement, firing, accelerate). Use `hold`, or `dpad` for direction pairs.
- **Tap**: one event per press (jump, use, switch weapon). Use `tap`. If the game enforces a recharge, add `cooldown` so the phone shows a timer.
- **Toggle**: the game flips state on each press (lock-on, crouch toggle). Use `toggle` only if the game expects the key to be *held* while on; otherwise it's a `tap`.
- **Analog**: mouse movement, gamepad sticks, or speed proportional to time held. Use `joystick` (2D), `trackpad` (1D), or `slider` (a throttle from 0 to 1).
- **System**: start, pause, resume, restart, menus. These don't go on the phone as buttons; they map to the SDK's phase (step 5).
- **Cosmetic or debug** (screenshots, FPS overlay): leave these on the keyboard.

### 3. Write `public/controls.js`: one table, both ends

```js
// public/controls.js: loaded by index.html AND remote.html
window.CONTROLS = Console.defineControls({
  move:  { type: 'dpad', axes: 'x', keys: { left: 'ArrowLeft', right: 'ArrowRight' }, guide: 'Hold to steer' },
  fire:  { type: 'hold', key: ' ', label: 'Fire', icon: 'crosshairs', tone: 'red', guide: 'Hold to shoot' },
  jump:  { type: 'tap', key: 'ArrowUp', label: 'Jump', icon: 'arrow-up', tone: 'green' },
  bomb:  { type: 'tap', key: 'b', label: 'Bomb', icon: 'bomb', tone: 'orange', cooldown: 3000, guide: 'Clears the screen. 3s recharge' },
});
```

| `type` | On the phone | What the hook does |
| --- | --- | --- |
| `hold` | button | Holds `key` down while pressed |
| `toggle` | latching button | Holds `key` down while on |
| `tap` | button, or an ability tile with `cooldown` | Taps `key` |
| `dpad` | arrows (`axes: 'x' \| 'y' \| 'xy'`) | Holds `keys.left/right/up/down` |
| `joystick` | analog stick, round or (`shape: 'square'`) a rounded square | Holds `keys.*` past a threshold (0.35) |
| `trackpad` | 1-axis elastic pad | Holds `keys.left/right` (or `up/down` with `axis: 'y'`) past the threshold |
| `slider` | fader, from 0 to 1 | None. Read it in player mode |
| `tilt` | tilt-to-steer switch | Holds `keys.left/right` past the threshold |

Every entry also takes the look: `label`, `icon` (a Font Awesome name), `tone` (`blue red pink green orange gold cyan violet slate white rainbow`), `size`, `guide` (the text on the big screen's labelled remote), and `slot` (`'hud' | 'actions' | 'move'`).

Use the key names the game actually checks:

- If it reads `e.key`, use `'ArrowLeft'`, `' '`, `'a'`.
- If it reads `e.code`, the bridge derives it: `' '` → `Space`, `'a'` → `KeyA`.
- If it reads `keyCode` or `which`, those are set as well.

### 4. Wire the big screen: `public/index.html`

Add the SDK after the game's own markup, and keep the game's canvas and scripts:

```html
<link rel="stylesheet" href="/sdk/console.css" />
<link rel="stylesheet" href="/sdk/host.css" />
...
<script src="/sdk/identity.js"></script>
<script src="/sdk/foley.js"></script>
<script src="/sdk/host.js"></script>
<script src="/sdk/controls.js"></script>
<script src="/controls.js"></script>
<!-- the game's scripts -->
<script src="/game.js"></script>
<script src="/console-hook.js"></script>
```

Then create `public/console-hook.js`. Pick one of two modes.

**A. Keyboard mode (no changes to the game).** Use this when the game has one player or one shared avatar, or when you're unsure. Every phone's input is pressed into the game's own key handlers. If the game only allows one player, pass `{ player: 'first' }` so only the first phone drives it.

```js
const host = Console.host({ title: 'Space Hopper', rules: { /* step 6 */ } });
Console.controlHook(host, CONTROLS);
```

**B. Player mode (true multiplayer).** Use this when the game can have N avatars. You give every phone its own entity and route its input there. This usually means a small change to the game: let it spawn more than one player, and have each one read its own input instead of a global key map.

```js
const host = Console.host({ title: 'Space Hopper', leaderboard: { columns: [{ key: 'score', label: 'Score' }] } });
host.on('join',  (p) => { p.data.ship = Game.spawnShip({ color: p.color, name: p.name }); });
host.on('leave', (p) => Game.removeShip(p.data.ship));
host.on('profile', (p) => p.data.ship && (p.data.ship.name = p.name));
Console.controlHook(host, CONTROLS, {
  mode: 'player',
  move: (p, { dir, down }) => { p.data.ship[dir] = down; },          // dpad edges
  fire: (p, down) => { p.data.ship.firing = down; },                // hold edges
  jump: (p) => p.data.ship.jump(),                                  // taps
  onAxis: (p, id, v) => { if (id === 'aim') p.data.ship.aim = v; }, // analog
});
// or read p.input directly each frame: for (const p of host.players.values()) p.data.ship.steer = p.input.move_left ? -1 : …
```

Either way:

- `player.color`, `player.name` and `player.glyph` are the player's identity. Show the name on their avatar.
- Leave the game's own keyboard handlers in place: they're the quickest way to test on a laptop.
- In keyboard mode, synthetic keys go to `document` and bubble to `window`. If the game listens on a specific element (a focused `<canvas>`, an iframe), pass `{ target: thatElement }`.
- If the game ignores synthetic input (it checks `e.isTrusted`, or polls a gamepad), use player mode and call the game's functions directly.

### 5. Map the game's flow onto the SDK's phases

The phone's Start/Pause button, the "Play again" button and the leaderboard are driven by the host's phase. Hook the game's own start, pause and game-over into it:

```js
host.on('start',  () => Game.start());      // lobby → running (also after 'reset')
host.on('pause',  () => Game.pause());
host.on('resume', () => Game.resume());
host.on('reset',  () => Game.restart());    // "Play again" after game over: put the world back
Game.onGameOver = () => host.end();         // phones show their rank + stats, the board shows standings
```

- If the game started on any key press, don't start it until `host.on('start')`, so the lobby (QR + rules) stays up.
- If the game has its own pause key, call `host.pause()` from it so the phones stay in sync. `host.toggle()` flips between start and pause.
- `host.running` and `host.phase` tell you where you are.

### 6. Rules, leaderboard and HUD

- **Rules:** put the game's instructions in `Console.host({ rules: { goal, scoring: [], do: [{ icon, text, color }], dont: [], note } })`. Strings may contain `<b>`. Or pass `rules: { html }`.
- **Leaderboard:** declare the columns with `leaderboard: { columns: [{ key: 'score', label: 'Score' }, { key: 'kills', label: 'K.O.' }] }`. Feed them with `host.stats(id, { score })` or `host.addStat(id, 'kills')`. The first column ranks players.
- **Phone HUD:** call `host.setState(id, { hp: 80, score: 120, bombCd: 2100 })` as values change, a few times a second at most; it's batched for you. On the phone, bind the controls:
  - `rk.meter({ label: 'Health', bind: 'hp' })` and `rk.stats([{ label: 'Score', bind: 'score' }])`.
  - Tap controls with a `cooldown` read `<id>Cd` (ms left) automatically.
- **Feedback on the phone:** `host.toast(id, 'Extra life!', '#4ce8a0')`, `host.buzz(id, [30, 40, 30])`, `host.event(id, 'hit')`, and the full-screen overlay `host.overlay(id, { tone: 'danger', icon: 'skull', title: 'Knocked out', text: 'back in {s}s', countdown: 3000 })`.
- **Settings:** `host.addToggle({ label: 'Music', value: true, onChange })` and `host.addCarousel({ label: 'Level', items: [{ name, image }], onChange })`. The carousel also appears in every phone's settings drawer.

### 7. The phone: `public/remote.html`

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no, viewport-fit=cover" />
  <title>Space Hopper Remote</title>
  <link rel="icon" href="data:," />
  <link rel="stylesheet" href="/sdk/console.css" />
  <link rel="stylesheet" href="/sdk/remote.css" />
  <link rel="stylesheet" href="/sdk/remotekit/remotekit.css" />
</head>
<body>
  <div id="controls"></div>
  <script src="/sdk/identity.js"></script>
  <script src="/sdk/remote.js"></script>
  <script src="/sdk/controls.js"></script>
  <script src="/sdk/remotekit/remotekit.js"></script>
  <script src="/controls.js"></script>
  <script>
    const remote = Console.remote({ title: 'Space Hopper', demo: { state: { hp: 72, score: 1480 } } });
    const rk = RemoteKit(remote);
    rk.auto(CONTROLS, {
      hud: [rk.meter({ label: 'Health', bind: 'hp' }), rk.stats([{ label: 'Score', bind: 'score' }])],
    });
  </script>
</body>
</html>
```

`rk.auto` puts direction controls in the `move` slot and pairs buttons into rows in `actions`. If you need a bespoke layout, call `rk.layout({ hud, actions, move })` with individual RemoteKit controls instead. Every control and option is shown in `sdk/remotekit/README.md`, and the live catalog is the RemoteKit gallery on the emberkit site (`accessories/remotekit.html` in the repository). `demo.state` is what the big screen's Rules → Remote preview shows, so give it plausible values.

### 8. Verify

1. Run `npm start`, open `http://localhost:3000` and check:
   - the QR code and Rules cards open;
   - the Remote tab shows the phone with labelled leader lines for every control;
   - Settings shows the room and players.
2. Open `http://localhost:3000/remote?room=<CODE>` in a phone-sized browser window, or scan the QR code on a real phone on the same Wi-Fi.
3. Join, pick a callsign, then press Start and check that the game starts.
4. Press every control. Each one must do exactly what its keyboard trigger did:
   - holds keep acting while held and stop on release;
   - taps fire once;
   - analog controls scale.
5. Rotate to landscape and repeat. Switch to left-handed and repeat.
6. Join with a second phone. In player mode, each phone controls its own avatar and colour.
7. Pause from one phone: the game pauses, and both phones show Resume and the trophy.
8. Play to game over: phones show their rank, the leaderboard is right, and "Play again" restarts.
9. Check that the browser console on both pages has no errors.

## Protocol reference (if you need to go below the SDK)

Relay messages over a WebSocket at `/`. The SDK sends all of these for you.

| From → to | Message |
| --- | --- |
| any → server | `{ type: 'join', room, role: 'game' \| 'remote', playerId?, name?, glyph? }`, `{ type: 'ping', t }` |
| server → game | `player-join { playerId, total, name, glyph }`, `player-leave { playerId, total }`, `profile { playerId, name, glyph }` |
| remote → game | Anything else, stamped with `playerId`. The SDK uses `input { input }`, `action { action, data }`, `sdk:start`, `sdk:leaderboard`, `sdk:pick` |
| game → remotes | `{ type: 'to', data, playerId? \| playerIds? }` (no target = everyone), `{ type: 'to-each', map: { [playerId]: data } }` |
| game → phone (SDK) | `sdk:welcome`, `sdk:phase`, `sdk:state`, `sdk:event`, `sdk:toast`, `sdk:buzz`, `sdk:overlay`, `sdk:over`, `sdk:carousel`, `sdk:pick` |

Custom messages work too: `host.send(id, 'my-type', data)` arrives as `remote.on('message:my-type')`, and `remote.send('my-type', data)` arrives as `host.on('message:my-type', (player, msg) => …)`. Don't use the `sdk:` prefix for your own types.

## API at a glance

**Host:** `Console.host(config)` takes `title`, `rules`, `leaderboard`, `settings`, `theme`, `remoteGuide`, `uiSounds`, `introCards`, `remotePath` and `qrOrigin`. It returns `host` with:

| Group | API |
| --- | --- |
| Events | `on(type, fn)` for `join`, `leave`, `profile`, `input`, `action`, `action:<name>`, `start`, `pause`, `resume`, `reset`, `end`, `phase`, `message`, `message:<type>`, `setting`, `pick`, `connect`, `disconnect` |
| State | `players` (a Map of player objects: `{ id, slot, color, colorName, name, glyph, input, state, stats, data, connected }`), `player(id)`, `phase`, `running`, `room`, `remoteURL`, `ping` |
| Phase | `start()`, `pause()`, `toggle()`, `end()` |
| To phones | `setState(id, obj)`, `stats(id, obj)`, `addStat(id, key, n)`, `event(id, name, data)`, `toast(id, text, color)`, `buzz(id, pattern)`, `overlay(id, opts \| null)`, `send(id, type, data)`, `broadcast(type, data)` |
| UI | `leaderboard.open/close/toggle()`, `showQR()`, `showRules()`, `closePanels()`, `addToggle()`, `addCarousel()`, `addRow()`, `setTheme({ start, end, shadow, fg, qrBanner, accent, gold, qrDark, qrLight })` (QR colours are hex, alpha allowed: `qrDark: '#000000e6', qrLight: '#ff3ca8'`) |

**Bridges:** `Console.controlHook(host, CONTROLS, opts)`, and the lower-level `Console.keyboardBridge(host, { inputKey: 'Key' }, { actions: { name: 'Key' } })`.

**Remote:** `Console.remote(config)` takes `title`, `root`, `identity`, `rotate`, `hand`, `startButton`, `leaderboardButton`, `sounds`, `haptics` and `demo`. It returns `remote` with:

| Group | API |
| --- | --- |
| Send | `input(key, value)`, `action(name, data)`, `send(type, data)` |
| Events | `on('state' \| 'event' \| 'event:<name>' \| 'phase' \| 'message' \| 'orientation' \| 'ready' \| …)` |
| State | `state`, `inputs`, `phase`, `playerId`, `color`, `name`, `landscape`, `demo` |
| Feedback | `toast()`, `buzz()`, `overlay()` |
| Custom controls | `release()`, `onRelease(fn)`, `toLocal(x, y)` |

**RemoteKit:** `RemoteKit(remote)` returns `rk` with:

- Controls: `button`, `group`, `dpad`, `joystick`, `trackpad`, `stick`, `ability`, `meter`, `stats`, `slider`, `face`, `tilt`.
- Layout: `layout`, `auto`, `row`, `col`, `fill`, `only`.
- State: `bind`.
