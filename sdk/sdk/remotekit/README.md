# RemoteKit

Ready-made phone controls for emberkit remotes. Each one presses in, flashes, springs back and gives a haptic tick. Each one is wired to the big screen in one line.

![The RemoteKit showcase page](https://emberkit.shuvam.xyz/assets/shots/showcase.png)

The live catalog is the **RemoteKit gallery**, `accessories/remotekit.html` on the emberkit site. Open it on a phone to feel the haptics; its "⌘ Try it on your phone" button shows a QR code for the page.

## Setup

```html
<link rel="stylesheet" href="/sdk/console.css" />
<link rel="stylesheet" href="/sdk/remote.css" />
<link rel="stylesheet" href="/sdk/remotekit/remotekit.css" />

<div id="controls"></div>

<script src="/sdk/identity.js"></script>
<script src="/sdk/remote.js"></script>
<script src="/sdk/remotekit/remotekit.js"></script>
<script>
  const remote = Console.remote({ title: 'My Game' });
  const rk = RemoteKit(remote);

  rk.layout({
    hud:     [rk.meter({ label: 'Health', bind: 'hp' })],
    actions: [rk.button({ label: 'Jump', icon: 'arrow-up', tone: 'green', tap: 'jump' })],
    move:    [rk.dpad({ axes: 'x' })],
  });
</script>
```

Every control does one of three things:

| What it does | Option | The big screen sees |
| --- | --- | --- |
| Held state | `hold: 'fire'`, `toggle: 'lock'`, and the `key` of a stick, slider, d-pad or tilt | `player.input.fire`. It is current every frame and fires `host.on('input')` when it changes |
| One-shot tap | `tap: 'jump'`, or `action: 'dash'` on an ability | `host.on('action:jump', player => …)` |
| Shows game state | `bind: 'hp'`, or `bind: { cooldown: 'dashCd' }` | Whatever the host sends with `host.setState(player.id, { hp, dashCd })` |

`guide: 'what it does'` adds a labelled leader line to the control in the big screen's **Rules → Remote** tab.

## Layout

`rk.layout({ hud, actions, move })` drops controls into three slots. The SDK adds the Start/Pause row at the bottom.

| Slot | Portrait | Landscape |
| --- | --- | --- |
| `hud` | Top | Top, full width |
| `actions` | Middle | Right column (left column in left-handed mode) |
| `move` | Bottom, above Start | Left column |

| Portrait | Landscape (the rotate button, or turn the phone) |
| --- | --- |
| ![Portrait layout](https://emberkit.shuvam.xyz/assets/shots/layout-portrait.png) | ![Landscape layout](https://emberkit.shuvam.xyz/assets/shots/layout-landscape.png) |

Helpers:

- `rk.row(...)` lays controls out side by side.
- `rk.col(...)` stacks them.
- `rk.group(...)` joins buttons edge to edge with the inner corners trimmed.
- `rk.fill(node)` stretches a control to the column's height in landscape.
- `rk.only('portrait' | 'landscape', node)` shows a control in one orientation only, for example a d-pad in portrait and a trackpad in landscape.

## Controls

### Buttons: `rk.button`

![Buttons in every tone](https://emberkit.shuvam.xyz/assets/shots/buttons.png)

```js
rk.button({ label: 'Fire', icon: 'crosshairs', tone: 'red', hold: 'fire' })   // input.fire while pressed
rk.button({ label: 'Jump', icon: 'arrow-up', tone: 'green', tap: 'jump' })   // action('jump')
```

- **Tones:** `blue` `red` `pink` `green` `orange` `gold` `cyan` `violet` `slate` `white` `rainbow`.
- **Sizes:** `sm` (44px), `md` (58px), `lg` (68px), `xl` (a quarter of the screen height).
- **Icons:** `icon` takes a Font Awesome name (`'bolt'`), a full class (`'fa-regular fa-star'`), an image URL or raw `<svg>`.

### Hold, toggle, group

![Held, toggled and disabled buttons](https://emberkit.shuvam.xyz/assets/shots/button-modes.png)

```js
rk.group(
  rk.button({ label: 'Fire', tone: 'red', hold: 'fire', repeatBuzz: 117 }),   // a tick per shot while held
  rk.button({ icon: 'lock-open', iconOn: 'lock', tone: 'pink', toneOn: 'red', toggle: 'lock' }))
```

`toggle` flips `input[key]` and swaps in `iconOn` / `labelOn` / `toneOn`. Set `button.disabled = true`, or bind `bind: { enabled: 'canJump' }`, to grey a button out.

### D-pad: `rk.dpad`

![Two-way d-pad](https://emberkit.shuvam.xyz/assets/shots/dpad.png)

```js
rk.dpad({ axes: 'x' })     // input.left / input.right (booleans)
rk.dpad({ axes: 'y' })     // input.up / input.down
```

### Cross and face buttons: `rk.dpad({ axes: 'xy' })`, `rk.face`

![Cross d-pad and A/B/X/Y face buttons](https://emberkit.shuvam.xyz/assets/shots/dpad-cross.png)

```js
rk.dpad({ axes: 'xy', axisKey: 'dir' })   // input.up/down/left/right, plus input.dir = { x, y }
rk.face({ buttons: [                       // top, left, right, bottom
  { label: 'Y', tone: 'gold', tap: 'y' }, { label: 'X', tone: 'blue', tap: 'x' },
  { label: 'B', tone: 'red', tap: 'b' },  { label: 'A', tone: 'green', hold: 'a' }] })
```

`keys: { left: 'steerLeft', … }` renames the input keys.

### Joystick: `rk.joystick`

![Joystick mid-drag](https://emberkit.shuvam.xyz/assets/shots/joystick.png)

```js
rk.joystick({ key: 'move' })                     // input.move = { x, y }, each -1…1, with a dead zone
rk.joystick({ key: 'move', shape: 'square' })    // the same stick in a square well with rounded corners
```

`shape` is `'circle'` (the default) or `'square'`. In `CONTROLS`, write it on the entry: `aim: { type: 'joystick', shape: 'square', … }`.

The thumb is tied to the centre by an elastic band, so the further you stretch it, the stiffer it gets. You can grab anywhere on the pad, and the thumb springs back when you let go. It handles multi-touch, and it works while the page is rotated into landscape.

### Trackpad: `rk.trackpad`

![Trackpad mid-drag](https://emberkit.shuvam.xyz/assets/shots/trackpad.png)

```js
rk.trackpad({ key: 'steer' })                 // input.steer = -1…1 (horizontal)
rk.stick({ key: 'pitch', axis: 'y' })         // the vertical version
```

### Ability tiles: `rk.ability`

![Ability tiles: ready, glowing, active, cooling, empty](https://emberkit.shuvam.xyz/assets/shots/abilities.png)

```js
rk.ability({ label: 'Boost', icon: 'angles-up', tone: 'rainbow', action: 'boost',
  bind: { cooldown: 'boostCd', cooldownTotal: 6000 } })
```

The host sends milliseconds left. The tile counts down locally between updates and holds still while the game is paused.

| `bind` key | Meaning |
| --- | --- |
| `cooldown`, `cooldownTotal` | Recharging: greyed out, with a refilling bar and a timer |
| `active`, `activeTotal` | Effect running: the tile sinks in, breathes and drains |
| `count` | Charges: shows ×n, and the tile is empty at 0 |
| `meta` | Any text for the little badge |
| `enabled` | `false` greys the tile out |

`glow: true` makes the tile pulse while it's ready. Tapping it too early shakes the tile and gives a "nope" buzz. Without a binding, use the methods instead: `.cooldown(ms, total)`, `.activate(ms, total)`, `.setCount(n)`, `.setMeta(text)`, `.setEnabled(bool)`.

### Meters: `rk.meter`

![Meters at full, warning and critical](https://emberkit.shuvam.xyz/assets/shots/meters.png)

```js
rk.meter({ label: 'Health', bind: 'hp', max: 100 })          // also: warn: 0.5, crit: 0.1, unit: '%' | '' | 'raw'
```

The bar flashes when the value drops and shimmers when it rises.

### Stats card: `rk.stats`

![Stats card](https://emberkit.shuvam.xyz/assets/shots/stats.png)

```js
rk.stats([
  { label: 'Score', bind: 'score' },                          // number: gold, bumps on change
  { label: 'Shields', bind: 'sh', kind: 'pips', max: 5 },     // pips
  { label: 'Lap', bind: 'lap', kind: 'text' }])               // text
```

### Faders: `rk.slider`

![Vertical and horizontal faders](https://emberkit.shuvam.xyz/assets/shots/sliders.png)

```js
rk.slider({ key: 'throttle', label: 'Throttle' })                          // input.throttle = 0…1
rk.slider({ key: 'aim', orient: 'horizontal', spring: true, rest: 0.5 })    // snaps back on release
```

The fader clicks at every tenth and gives a heavier tick at either end. `steps: n` snaps it to n detents.

### Tilt: `rk.tilt`

![Tilt switch off and on](https://emberkit.shuvam.xyz/assets/shots/tilt.png)

```js
rk.tilt({ key: 'tilt', range: 30 })   // input.tilt = -1…1 while on (30° = full lock)
```

On iPhone, it asks for motion permission the first time it's switched on.

## Haptics

Every control buzzes when pressed. Most also give a lighter tick on release, at detents or end stops, and when a stick changes direction.

| Event | Pattern (ms) |
| --- | --- |
| Button press | `12` |
| D-pad or stick grab | `8` |
| Toggle on / off | `[14, 40, 22]` / `10` |
| Ability fires | `20` |
| Ability not ready | `[6, 30, 6]` |
| Fader detent / end stop | `5` / `18` |
| Release | `4` |

- **Android** uses the Vibration API.
- **iPhone (iOS 18+)** has no Vibration API. The SDK clicks a hidden `<input switch>`, which Safari answers with a system tick, so patterns collapse to a single tap.
- **Per control:** `buzz: [20, 30, 20]` overrides the press pattern and `buzz: 0` silences it.
- **Whole remote:** `Console.remote({ haptics: false })` turns haptics off.
- **From the game:** the host can buzz a phone directly with `host.buzz(playerId, pattern)`.

## Restyling

Tones are CSS custom properties, so you can recolour one or add your own:

```css
.rk-tone-red { --rk-bg: #e0245e; --rk-edge: #8a0f33; }
.rk-tone-lava { --rk-bg: linear-gradient(#ffb347, #ff5e3a); --rk-edge: #7a1d00; --rk-fg: #fff; --rk-shade: rgba(120,20,0,0.3); }
```

```js
rk.button({ label: 'Erupt', tone: 'lava', tap: 'erupt' })   // tone: 'lava' uses your .rk-tone-lava
```

The shared tokens (`--accent`, `--gold`, `--neo-font`, `--shadow-depth`) live in `sdk/console.css`.

## Your own controls

A custom control needs two things from the remote:

- `remote.input(key, value)` for held state and `remote.action(name)` for taps.
- `remote.onRelease(fn)` to let go of anything held when the layout rotates or an overlay covers the controls.

For pointer maths, convert screen coordinates with `remote.toLocal(clientX, clientY)`, because the page may be rotated 90°. `rk.bind(state => …)` gives you the host's state, and `remote.buzz(pattern)` gives you haptics.
