# Running Otium

Otium is a few programs on your Mac. They find jobs, answer the dashboard and start your agent when there
is work.

```bash
otium start      # start everything
otium status     # what is running
otium open       # open the dashboard
otium stop       # stop everything; nothing is lost
```

After a crash or a restart each job goes on from where it was. While applications are going out, the Mac
is kept awake when it is on power. Closing the lid still puts it to sleep.

## The Mac app

```bash
otium app install      # build it, put it in Applications and open it
otium app status       # where it is, and whether it is current
otium app uninstall    # remove it; your data and the services stay
```

The app shows the dashboard in a window of its own and puts a sun in the menu bar with what is going on.
It shows notifications and can start when you log in. The dashboard in a browser works as before.

- **It is built on your Mac**, because macOS blocks a downloaded app without a paid Apple signature. A copy
  sent to someone else would be blocked, so everyone installs their own. The first build downloads
  Electron.
- **Opening it starts Otium.** Quitting stops it, but asks first when work is going on, and can leave it
  running. What `otium stop` stopped stays stopped until you start it.
- **It watches the services.** If the main one died, it starts everything again, at most three times in
  ten minutes. If another died it tells you, because an application may be under way.
- **PDFs** open in Quick Look, and links to postings in your browser.

To work on the app itself: `npm --prefix app ci`, then `npm --prefix app run typecheck`.

## Updating

In the Mac app, **Settings** shows when a new version is out and what it changes. **Update now** stops
Otium, updates it and starts it again. It asks first when an agent is at work.

In the terminal:

```bash
otium update --check   # only look
otium update
```

The update first copies your database to `backup/` in your data folder and keeps the last three copies.
You get released versions only, each with its notes in the [changelog](../../CHANGELOG.md). Running services keep the old version until `otium stop` and `otium start`. It works only on a clone of
`main` without changes of your own. Your data and settings are not touched.

## Start on a schedule

```bash
otium set_schedule --days '["mon","tue","wed","thu","fri"]' --time 08:30
otium remove_schedule
```

The Mac starts Otium at that time; if it slept, when it wakes. This only starts Otium. Whether it applies
is still your choice on the **Autopilot** page.

## Start when needed

```bash
otium on-demand install
otium on-demand status
otium on-demand uninstall
```

Nothing runs until something asks for it: opening the dashboard, or a chat with your agent. Otium starts
in a few seconds and stops again after an hour without work. This does not work when Otium or your data is
in `Desktop`, `Documents` or `Downloads`, because macOS keeps background jobs out of them.

## Silent mode

```bash
otium quiet on
otium quiet off
otium quiet hours 23:00 08:00
```

Otium goes on working and shows no notifications. When silence ends you get one with what happened.

## Under the hood

| Process | Port on 127.0.0.1 | What it does |
| --- | --- | --- |
| `pipeline` | 8930, with 8932 and 4100 | The service: state, limits, the browser proxy and the model proxy |
| `browser` | 8931 | Playwright MCP with a Chrome profile of its own (`runs/browser-profile`) |
| `review` | 6090 | The dashboard |

`otium` calls [`scripts/otium.sh`](../../scripts/otium.sh), which starts them, reads the keys from the
Keychain and hands each only to the process that needs it. Logs are in `runs/services/`. Chrome is kept in
the background while the agent works, so it does not take the keyboard from you.
