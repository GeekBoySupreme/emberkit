# emberkit

Two folders: `sdk/` is the emberkit SDK (a runnable Node project); `accessories/` is the static showcase + docs site.
To plug a game into the SDK, follow @sdk/AGENTS.md and only edit `sdk/public/`. After changing anything in `sdk/`, run `node accessories/build.js` to refresh the site's vendored files, screenshots and `sdk.zip`.
