# Your first practice

In practice Otium does everything except press Submit, so you can read what it would send.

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

`init` can be left early: once Otium runs, the dashboard opens its own
[guided setup](dashboard.md#guided-setup) for whoever has no profile yet, which reads the CV you have
and asks only what the parts you chose need.

The last step puts the `otium` command on your PATH. Until then, run it as `./otium` in the
checkout. The setup by hand is in [prerequisites](setup/prerequisites.md).

## 2. Sign in to the job boards

```bash
otium login
```

You sign in once, in the Chrome window Otium uses. A board you skip is not read.

## 3. Let it practise

```bash
otium start
otium set_autopilot --on true --practice true
otium open
```

The **Autopilot** page asks the same: whether Otium applies by itself, and whether it only practises. It
needs a base CV you approved (CVs, Base CVs), and says there what else is missing.

## 4. Read the results

In the dashboard, open each job on **Autopilot** to read its CV and letter. **Applications**, Needs you lists what waits for you
and why, and is where you answer it. `otium doctor` checks the setup and gives a fix for each problem.

## 5. Go live

```bash
otium set_autopilot --on true --practice false
otium set_schedule --days '["mon","tue","wed","thu","fri"]' --time 08:30   # have the Mac start Otium on those days
otium quiet on                       # no notifications until `otium quiet off`
```

The jobs it practised on are applied to then, once each. `otium set_autopilot --on false` switches it
off. `otium help` lists every command.

## Is it running?

Bare `otium` shows a status line, and `otium status` lists each service. `otium stop` stops
everything and keeps your state. For Otium as a Mac app
with its sun in the menu bar, run `otium app install` ([The Mac app](reference/running.md#the-mac-app)).
For only a dot in the menu bar, without the app, install [SwiftBar](https://swiftbar.app) (`brew install --cask swiftbar`), open it
once to choose a plugin folder, then run `otium menubar install`.

## Updating

```bash
otium update
```

In the [Mac app](reference/running.md#the-mac-app) it is one click: when a new version is out, Settings
says what it changes and has the button **Update now**, which also restarts Otium.

`otium update` copies your database to `backup/before-update-….db` in your data directory (the last three
are kept), pulls the newest Otium, and reinstalls packages and rebuilds the dashboard if they changed.
Running services keep the old code until `otium stop` and `otium start`. `otium update --check` only looks. It needs a git clone on `main`
with no edits to tracked files; your data, settings and `runs/` are never touched.
