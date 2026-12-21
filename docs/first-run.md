# Your first dry run

A dry run does everything except press Submit, so you can read what Otium would send.

## 1. Set up

```bash
npm create otium
```

This clones Otium into `./otium` and starts the guided setup. By hand instead:

```bash
git clone https://github.com/HarshVirani914/otium.git
cd otium
./otium init
```

`init` installs what is missing, makes your data folder from
[`examples/user-data`](../examples/user-data), helps an agent interview you to write your approved
CV text, asks what you are looking for, sets up the mailbox, the model and the vault, and checks
everything. Run it again at any time; each step shows what is set and offers to keep it. Secrets go
to the macOS Keychain. Every other setting is changed in the dashboard or with `otium settings`.

The last step puts the `otium` command on your PATH. Until then, run it as `./otium` in the
checkout. The setup by hand is in [prerequisites](setup/prerequisites.md).

## 2. Sign in to the job boards

```bash
otium login
```

You sign in once, in the Chrome window Otium uses. A board you skip is left out of the run.

## 3. Run it

```bash
otium start
otium run dry
otium open
```

## 4. Read the results

In the dashboard, open each job to read its CV and letter. **Needs you** lists what waits for you
and why. `otium doctor` checks the setup and gives a fix for each problem.

## 5. Go live

```bash
otium run live
otium set_schedule --harness hermes --days '["mon","tue","wed","thu","fri"]' --time 08:30 --dry-run=false   # start by itself on those days
otium quiet on                       # no notifications until `otium quiet off`
```

`otium help` lists every command.

## Is it running?

Bare `otium` shows a status line, and `otium status` lists each service. `otium stop` stops
everything and keeps your state; `otium run stop` stops only the running run. For a dot in the
macOS menu bar, install [SwiftBar](https://swiftbar.app) (`brew install --cask swiftbar`), open it
once to choose a plugin folder, then run `otium menubar install`.

## Updating

```bash
otium update
```

This pulls the newest Otium, reinstalls packages and rebuilds the dashboard if they changed. Running
services keep the old code until `otium stop` and `otium start`. It needs a git clone on `main`
with no edits to tracked files; your data, settings and `runs/` are never touched.
