// Otium as a Mac app: one window with the dashboard, the sun in the menu bar with its small panel,
// notifications and opening at login. The services stay processes of their own (keeper.ts), and the
// user's data and settings stay where they are; the app keeps only whether its sun is shown.

import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, screen, session, shell, Tray, type IpcMainInvokeEvent, type WebContents } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Server } from "node:net";
import { uptime } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { readConfig } from "./config.ts";
import { Keeper, readServices } from "./keeper.ts";
import { whereTo } from "./links.ts";
import { readNewer, readNow, runOtium } from "./otium.ts";
import { forgetPdfs, keepPdf } from "./pdf.ts";
import { listen, type Message } from "./socket.ts";
import { Updates } from "./updates.ts";
import { barTitle, barWords, quitQuestion, updateQuestion, type AutopilotNow } from "./words.ts";

const LOOK_MS = 5_000;
const NEWER_MS = 6 * 60 * 60_000;
const PANEL_WIDTH = 372;

const config = readConfig(join(process.resourcesPath, "otium.json"));
const services = join(config.root, "runs", "services");
const here = import.meta.dirname;
const waitingPage = join(here, "waiting.html");
/** Copies of the PDFs that were looked at, for the time the app is open. */
const pdfs = join(app.getPath("userData"), "shown");
const preferences = join(app.getPath("userData"), "app.json");

let menuBar = readMenuBar();
let now: { autopilot: AutopilotNow; waiting: number } | null = null;
let main: BrowserWindow | null = null;
let panel: BrowserWindow | null = null;
let tray: Tray | null = null;
let line: Server | null = null;
/** Set once the user has answered what happens to the services, so that quitting goes through. */
let leaving = false;
/** Set when an update built this app anew: it starts again once the services are back. */
let replaced = false;
/** Where the user was, for when the dashboard comes back. */
let place = "";
const shown = new Map<string, Notification>();

const keeper = new Keeper({
  look: () => readServices(services, new Date(Date.now() - uptime() * 1000)),
  now: () => performance.now(),
  otium: (command) => runOtium(config, command),
  changed: () => {
    if (keeper.state.phase !== "running") now = null;
    for (const window of [main, panel]) if (window) show(window);
    tellPages();
    drawBar();
    if (keeper.state.phase === "running") void look();
  },
});

const updates = new Updates({ look: () => readNewer(config), keeper, now: () => Date.now(), changed: () => tellPages() });

function readMenuBar(): boolean {
  try {
    return (JSON.parse(readFileSync(preferences, "utf8")) as { menuBar?: unknown }).menuBar !== false;
  } catch {
    return true;
  }
}

// --- Pages --------------------------------------------------------------------------------

const webPreferences = { preload: join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true };

/** Shows the dashboard while it runs, else the app's own page that says what is going on. */
function show(window: BrowserWindow): void {
  const small = window === panel;
  const contents = window.webContents;
  if (keeper.state.phase === "running") {
    const at = config.dashboard + (small ? "#menu-bar" : place);
    if (whereTo(contents.getURL(), config.dashboard) !== "here") void contents.loadURL(at).catch(() => {});
  } else if (!contents.getURL().startsWith(pathToFileURL(waitingPage).href)) {
    if (!small && whereTo(contents.getURL(), config.dashboard) === "here") place = new URL(contents.getURL()).hash;
    void contents.loadFile(waitingPage, { query: small ? { small: "1" } : {} }).catch(() => {});
  }
}

/** Keeps a page to the dashboard: everything else it leads to opens in the user's browser, or not at all. */
function guard(contents: WebContents): void {
  contents.on("will-navigate", (event) => {
    const where = whereTo(event.url, config.dashboard);
    if (where === "here") return;
    event.preventDefault();
    if (where === "browser") void shell.openExternal(event.url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    const where = whereTo(url, config.dashboard);
    if (where === "browser") void shell.openExternal(url);
    if (where === "here") openMain(new URL(url).hash);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

function openMain(hash?: string): void {
  if (hash) place = hash;
  if (!main) {
    main = new BrowserWindow({ width: 1320, height: 900, minWidth: 420, minHeight: 560, title: "Otium", backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a1122" : "#ffffff", webPreferences });
    main.on("closed", () => {
      main = null;
      // Without the sun the Dock is the only way back in.
      if (menuBar) app.dock?.hide();
    });
    // The page may be asked for in the moment the dashboard goes down.
    main.webContents.on("did-fail-load", (_e, code, _d, _url, isMain) => {
      if (isMain && code !== -3) setTimeout(() => main && show(main), 2_000);
    });
    void app.dock?.show();
    show(main);
  } else if (hash && keeper.state.phase === "running") {
    void main.webContents.loadURL(config.dashboard + hash).catch(() => {});
  }
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
  panel?.hide();
  if (keeper.state.phase === "stopped") void keeper.open();
}

// --- Menu bar -----------------------------------------------------------------------------

function drawBar(): void {
  if (!menuBar) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    const sun = nativeImage.createFromPath(join(here, "sunTemplate.png"));
    sun.setTemplateImage(true);
    tray = new Tray(sun);
    tray.on("click", togglePanel);
    tray.on("right-click", () => tray?.popUpContextMenu(barMenu()));
  }
  tray.setTitle(barTitle(keeper.state.phase, now?.autopilot ?? null), { fontType: "monospacedDigit" });
  tray.setToolTip(barWords(keeper.state.phase, now?.autopilot ?? null, now?.waiting ?? 0));
}

function barMenu(): Menu {
  const { phase } = keeper.state;
  return Menu.buildFromTemplate([
    { label: barWords(phase, now?.autopilot ?? null, now?.waiting ?? 0), enabled: false },
    { type: "separator" },
    { label: "Open Otium", click: () => openMain() },
    phase === "running"
      ? { label: "Stop Otium", click: () => void stopServices() }
      : { label: "Start Otium", enabled: phase === "stopped" || phase === "failed", click: () => void keeper.restart() },
    ...(updates.state.kind === "newer" ? [{ label: "Update Otium", enabled: phase !== "updating", click: () => void update() }] : []),
    { label: "Open at login", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (item) => change({ openAtLogin: item.checked }) },
    { type: "separator" },
    { label: "Quit Otium", click: () => app.quit() },
  ]);
}

function togglePanel(): void {
  if (panel?.isVisible()) return panel.hide();
  if (!panel) {
    panel = new BrowserWindow({ width: PANEL_WIDTH, height: 300, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, type: "panel", webPreferences });
    panel.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    panel.webContents.on("before-input-event", (_event, input) => {
      if (input.key === "Escape") panel?.hide();
    });
    panel.on("blur", () => panel?.hide());
    panel.on("closed", () => (panel = null));
    show(panel);
  }
  placePanel();
  panel.show();
}

function placePanel(): void {
  if (!panel || !tray) return;
  const sun = tray.getBounds();
  const { workArea } = screen.getDisplayNearestPoint({ x: sun.x, y: sun.y });
  // The work area starts at the top of the screen when the menu bar hides by itself.
  const middle = Math.round(sun.x + sun.width / 2 - PANEL_WIDTH / 2);
  panel.setPosition(Math.min(Math.max(middle, workArea.x + 8), workArea.x + workArea.width - PANEL_WIDTH - 8), Math.max(workArea.y, sun.y + sun.height) + 6);
}

// --- What pages and Otium ask of the app --------------------------------------------------

const state = () => ({ ...keeper.state, openAtLogin: app.getLoginItemSettings().openAtLogin, menuBar, version: app.getVersion(), update: updates.state });

function tellPages(): void {
  for (const window of [main, panel]) window?.webContents.send("app:state", state());
}

function change(to: { openAtLogin?: unknown; menuBar?: unknown }): void {
  if (typeof to.openAtLogin === "boolean") app.setLoginItemSettings({ openAtLogin: to.openAtLogin });
  if (typeof to.menuBar === "boolean") {
    menuBar = to.menuBar;
    mkdirSync(app.getPath("userData"), { recursive: true });
    writeFileSync(preferences, JSON.stringify({ menuBar }));
    drawBar();
    if (!menuBar) {
      panel?.close();
      void app.dock?.show();
    }
  }
  tellPages();
}

/** Answers `channel` only for the dashboard and the app's own page, in one of the app's two windows. */
function handle(channel: string, answer: (event: IpcMainInvokeEvent, given: unknown) => unknown): void {
  ipcMain.handle(channel, (event, given: unknown) => {
    const from = event.senderFrame?.url ?? "";
    const known = whereTo(from, config.dashboard) === "here" || from.startsWith(pathToFileURL(waitingPage).href);
    if (!known || (event.sender !== main?.webContents && event.sender !== panel?.webContents)) throw new Error("not for this page");
    return answer(event, given);
  });
}

handle("app:state", () => state());
handle("app:set", (_e, to) => {
  if (typeof to === "object" && to !== null) change(to);
  return state();
});
handle("app:start", () => void keeper.restart());
handle("app:look", () => updates.look());
handle("app:update", () => update());
handle("app:open", (_e, hash) => openMain(typeof hash === "string" && hash.startsWith("#") ? hash : undefined));
handle("app:pdf", (_e, given) => {
  const { name, content } = (given ?? {}) as { name?: unknown; content?: unknown };
  const file = keepPdf(pdfs, name, content);
  if (file === null) throw new Error("This is not a PDF.");
  main?.previewFile(file);
});
handle("app:fit", (event, height) => {
  if (event.sender !== panel?.webContents || typeof height !== "number" || !Number.isFinite(height)) return;
  panel.setContentSize(PANEL_WIDTH, Math.round(Math.min(Math.max(height, 120), 640)));
});

async function take(message: Message): Promise<boolean> {
  if (message.do === "open") return openMain(), true;
  if (message.do === "relaunch") {
    if (keeper.state.phase === "updating") replaced = true;
    else relaunch();
    return true;
  }
  return notify(message);
}

/** The app in its new version, in place of this one. The services go on. */
function relaunch(): void {
  leaving = true;
  app.relaunch();
  setTimeout(() => app.quit(), 100);
}

/** Updates Otium, asking first when that would cut off a job. */
async function update(): Promise<void> {
  if (keeper.state.phase === "updating") return;
  await look();
  const question = updateQuestion(keeper.state.phase, now?.autopilot ?? null);
  if (question) {
    const { response } = await dialog.showMessageBox({ type: "warning", message: "Update Otium now?", detail: question, buttons: ["Update", "Not now"], defaultId: 1, cancelId: 1 });
    if (response !== 0) return;
  }
  await updates.run();
  const { problem, blocked } = updates.state;
  if (replaced) return relaunch();
  if (problem ?? blocked) await dialog.showMessageBox({ type: "warning", message: "Otium was not updated", detail: problem ?? blocked ?? "" });
}

/** Shows a notification whose click opens its job; false when macOS does not let the app. */
function notify({ title, message, jobId }: Extract<Message, { do: "notify" }>): Promise<boolean> {
  const key = jobId ?? "otium";
  shown.get(key)?.close();
  const notice = new Notification({ title, body: message });
  // Kept, as a notification that is garbage collected no longer hears its click.
  shown.set(key, notice);
  notice.on("click", () => openMain(jobId ? `#job=${encodeURIComponent(jobId)}` : "#autopilot"));
  return new Promise((resolve) => {
    notice.once("show", () => resolve(true));
    notice.once("failed", () => resolve(false));
    // Neither comes while macOS asks the user whether Otium may notify them.
    setTimeout(() => resolve(false), 3_000);
    notice.show();
  });
}

// --- Watching and leaving -----------------------------------------------------------------

async function look(): Promise<void> {
  await keeper.tick();
  now = keeper.state.phase === "running" ? await readNow(config) : null;
  drawBar();
}

/** Asks when stopping would end something; true when the services were stopped. */
async function stopServices(): Promise<boolean> {
  await look();
  const question = quitQuestion(keeper.state.phase, now?.autopilot ?? null);
  if (question) {
    const { response } = await dialog.showMessageBox({ type: "warning", message: "Stop Otium?", detail: question, buttons: ["Stop", "Let it run"], defaultId: 1, cancelId: 1 });
    if (response !== 0) return false;
  }
  await keeper.stop();
  return true;
}

async function leave(): Promise<void> {
  if (keeper.state.phase === "updating") {
    // Half an update would leave Otium without its packages.
    await dialog.showMessageBox({ message: "Otium is updating", detail: "Quit it when it is done, in a minute or a few." });
    return;
  }
  await look();
  const { phase } = keeper.state;
  const question = quitQuestion(phase, now?.autopilot ?? null);
  let stop = phase === "running" || phase === "failed";
  if (question) {
    const { response } = await dialog.showMessageBox({
      type: "warning",
      message: "Quit Otium?",
      detail: `${question} It can also go on without the app.`,
      buttons: ["Quit, but let it go on", "Stop everything and quit", "Cancel"],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 2) return;
    stop = response === 1;
  }
  if (stop) await keeper.stop();
  leaving = true;
  app.quit();
}

let asking = false;
app.on("before-quit", (event) => {
  if (leaving) return;
  event.preventDefault();
  if (asking) return;
  asking = true;
  void leave().finally(() => (asking = false));
});
app.on("will-quit", () => {
  line?.close();
  forgetPdfs(pdfs);
});
app.on("window-all-closed", () => {});
app.on("web-contents-created", (_event, contents) => guard(contents));
app.on("activate", () => openMain());
app.on("second-instance", () => openMain());

if (!app.requestSingleInstanceLock()) {
  leaving = true;
  app.quit();
} else {
  app.whenReady().then(async () => {
    // A Mac that shuts down ends the services itself and must not be held up by a question.
    powerMonitor.on("shutdown", () => {
      leaving = true;
      app.quit();
    });
    session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === "clipboard-sanitized-write"));
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => permission === "clipboard-sanitized-write");
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        { label: "File", submenu: [{ label: "Open Window", accelerator: "Cmd+N", click: () => openMain() }, { role: "close" }] },
        { role: "editMenu" },
        { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
        { role: "windowMenu" },
      ]),
    );
    // What an app that was ended by force left.
    forgetPdfs(pdfs);
    mkdirSync(services, { recursive: true });
    // Without its line the app still works; notifications then come through terminal-notifier.
    line = await listen(join(services, "app.sock"), take).catch(() => null);
    drawBar();
    if (app.getLoginItemSettings().wasOpenedAtLogin && menuBar) app.dock?.hide();
    else openMain();
    await keeper.open();
    setInterval(() => void look(), LOOK_MS);
    void updates.look();
    setInterval(() => void updates.look(), NEWER_MS);
  }, () => app.exit(1));
}
