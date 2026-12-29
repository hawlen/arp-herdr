# Herdr setup: working rules

`home/` in this repo is a Herdr home, possibly the one the person is working in right now. Herdr reloads
a mod the moment one of its files is saved, so a half-finished save or a mistake shows up in the tool in use.

## Changing a mod

Never edit files under `home/mods/` in place. Change a copy and install it:

    node bin/herdr-mod.mjs stage <mod>      # then edit .stage/tree/home/mods/<mod> and .stage/tree/tests/<mod>
    node bin/herdr-mod.mjs install <mod>    # the mod's tests and Herdr's check must pass; then it goes live
    node bin/herdr-mod.mjs rollback <mod>   # the files as they were before the last install

`install` refuses a copy whose tests or `herdr-app check` fail (nothing is changed), puts each file in place
by one rename with `main.js` last, and puts the old files back by itself when Herdr reports an error for the
mod afterwards. A mod that does not exist yet arrives as a whole folder, with its `mod.json`.
Layout, key and settings files are not covered by the tool: change one line at a time and look for a
`*.error` file beside it afterwards.

## A draw must be cheap

Herdr cuts a mod's render that runs too long and lays "This view could not be re-rendered ... interrupted"
over the view. On a busy machine a draw that takes 20 ms on a quiet one can take 100 ms. In a `render`:

- read Herdr's lists (`agents()`, `terminals()`, `layout()`) once, not once per row;
- never parse a file or a long text: work it out when the data changes, and keep the result;
- build only what is shown (not the other tab's content).

The Next steps panel writes slow and cut draws, with where the time went, to
`home/data/next-steps-render.log`. Read it first when the banner shows.

## Checking without disturbing the person

Do not open a second Herdr window while they work: every terminal takes the size of the window opened last.
Check with the node tests (`node --test tests/<mod>/*.test.mjs`) and `herdr-app check`; a read-only
`herdr-app shot` of their own window is fine. What only a pointer or a look can prove, say so and let them try.
