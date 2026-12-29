# This Herdr: notes for agents

This home may be the Herdr window the person is working in. Herdr reloads a mod the moment one of its files is saved.

- Do not edit files under `mods/` in place. From the repo root (one folder up): `node bin/herdr-mod.mjs stage <mod>`,
  edit the copy it names, then `node bin/herdr-mod.mjs install <mod>`. It installs only what passes the mod's
  tests and `herdr-app check`, and puts the old files back when Herdr reports an error.
- A mod's `render` must be cheap, or Herdr cuts it and shows "This view could not be re-rendered": read
  `agents()`, `terminals()` and `layout()` once per render, never parse files or long texts in it, build only
  what is shown. Slow and cut draws of the right panel are in `data/next-steps-render.log`.
- Do not open a second Herdr window while the person works: every terminal takes its size.
- More: `../CLAUDE.md` and `../README.md`.
