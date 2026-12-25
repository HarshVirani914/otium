import { useEffect, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { core } from "@/core/api"
import { Accounts } from "@/core/accounts"
import { Answers, OpenQuestions } from "@/core/answers"
import { headlineOf as basesHeadline } from "@/core/cv-words"
import { Documents } from "@/core/documents"
import { Mailbox } from "@/core/mailbox"
import { useProfile } from "@/core/profile-state"
import { headlineOf, type ApplicationsView } from "@/core/track-words"
import { usePoll } from "@/lib/use-poll"
import { MenuBarPage } from "@/pages/menu-bar"
import { ApplicationsPage } from "@/pages/applications"
import { BaseCvsPage } from "@/pages/base-cvs"
import { JobsPage } from "@/pages/jobs"
import { MakeCvPage } from "@/pages/make-cv"
import { ProfilePart, SaveBar } from "@/pages/profile"
import { SearchesPage } from "@/pages/searches"
import { SettingsPage } from "@/pages/settings"
import { AutopilotPage } from "@/pages/autopilot"
import { headlineOf as autopilotHeadline } from "@/core/autopilot-words"
import { ALL_ON, PartsContext } from "@/core/parts"
import { SwitchedOff } from "@/pages/switched-off"
import { TravelPage } from "@/pages/travel"
import { KeptForYou } from "@/core/kept-for-you"
import { WhoWritesPage } from "@/pages/who-writes"
import { homeOf, NAV, partOf, routeFromHash, setupFromHash, viewsOf } from "@/routes"
import { SetupPage } from "@/setup/setup"
import { SkyHeader } from "@/sky/header"
import { SideNav, SubNav } from "@/ui/page"

const POLL_MS = 5000

/** Changes the page with a cross-fade where the browser has View Transitions and motion is welcome. */
function changePage(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }
  // Where nothing is drawn, a fade would hold the page back until something is.
  if (doc.startViewTransition && !document.hidden && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    // A fade cut short by the next page change still changes the page.
    doc.startViewTransition(() => flushSync(update)).ready.catch(() => {})
  } else update()
}

// A notification's click opens #job=<id>: that job, among the applications.
const jobFromHash = (): string | null => {
  const m = /^#job=(.+)$/.exec(window.location.hash)
  return m?.[1] ? decodeURIComponent(m[1]) : null
}

const onHashChange = (told: () => void) => {
  window.addEventListener("hashchange", told)
  return () => window.removeEventListener("hashchange", told)
}

/** The dashboard, or the panel the Mac app shows under its sun in the menu bar. */
export function App() {
  const panel = useSyncExternalStore(onHashChange, () => window.location.hash === "#menu-bar")
  return panel ? <MenuBarPage /> : <Dashboard />
}

function Dashboard() {
  const [hash, setHash] = useState(window.location.hash)
  const autopilot = usePoll(core.autopilot, POLL_MS)
  const parts = autopilot.data?.parts ?? ALL_ON
  const setup = usePoll(core.setup, 0)
  // An address that names no page opens the setup until it is finished, then the first page that is not switched off.
  const unnamed = /^#?\/?$/.test(hash)
  const step = setupFromHash(hash) ?? (unnamed && setup.data?.needed ? "" : null)
  const route = routeFromHash(unnamed ? homeOf(parts) : hash)
  const part = partOf(route.view)
  const off = part !== null && !parts[part]
  const [focus, setFocus] = useState(jobFromHash)

  useEffect(() => {
    let shown = window.location.hash
    const onHash = () => {
      const [from, to] = [routeFromHash(shown), routeFromHash(window.location.hash)]
      shown = window.location.hash
      const update = () => {
        setHash(shown)
        setFocus(jobFromHash())
      }
      // A filter of the page that is open is no change of page.
      if (from.view === to.view && from.tab === to.tab) update()
      else changePage(update)
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])

  const waiting = usePoll(core.needsYou, POLL_MS)

  // Only the Applications page needs them, so no other page asks.
  const applying = route.view === "applications"
  const tracks = usePoll(() => (applying ? core.tracks() : Promise.resolve(null)), POLL_MS)
  const { refresh } = tracks
  useEffect(() => {
    if (applying) void refresh()
  }, [applying, refresh])

  const onCvs = route.view === "cvs"
  const bases = usePoll(() => (onCvs ? core.baseCvs() : Promise.resolve(null)), POLL_MS)
  const { refresh: refreshBases } = bases
  useEffect(() => {
    if (onCvs) void refreshBases()
  }, [onCvs, refreshBases])

  // Held here so that unsaved changes survive a look at another page.
  const onProfile = route.view === "profile"
  const onSearches = route.view === "jobs" && route.tab === "searches"
  const profile = useProfile(onProfile || onSearches)
  const answers = usePoll(() => (onProfile ? core.answers() : Promise.resolve(null)), POLL_MS)
  const { refresh: refreshAnswers } = answers
  useEffect(() => {
    if (onProfile) void refreshAnswers()
  }, [onProfile, refreshAnswers])

  const waits = waiting.data?.jobs.length ?? 0
  const views = viewsOf(route.view)

  useEffect(() => {
    if (step === null) document.title = `${NAV.find((n) => n.view === route.view)?.label} | Otium`
  }, [route.view, step])

  if (step !== null) return <SetupPage named={step} setup={setup} autopilot={autopilot} />
  // Which of the two an address without a page opens is not known yet; showing one and then the other would flash.
  if (unnamed && !setup.data && !setup.error) return null
  // One job fills the window; the address is new only when the user opens another one.
  if (route.tab === "travel" && !off) return <PartsContext value={parts}><TravelPage key={hash} hash={hash} /></PartsContext>
  return (
    <PartsContext value={parts}>
    <div className="flex min-h-svh flex-col">
      <SkyHeader route={route} autopilot={autopilot.data} unreachable={autopilot.error !== null} waiting={waits} says={applying && tracks.data ? headlineOf(tracks.data) : onProfile ? { title: "What Otium knows about you", text: "CVs, letters and forms use what stands here, and nothing else." } : route.view === "autopilot" && autopilot.data ? autopilotHeadline(autopilot.data) : route.tab === "base" && bases.data ? basesHeadline(bases.data) : null} />
      <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-4.5 pb-10 sm:px-10" style={{ viewTransitionName: "main" }}>
        {setup.data?.needed ? <p className="on-notice self-start rounded-full bg-notice px-5 py-2 text-notice-foreground">The setup is not finished. <a className="font-bold underline" href="#setup">Go on with it</a></p> : null}
        {off ? <SwitchedOff part={part} /> : <>
        {views.length > 0 && !onProfile && route.view !== "jobs" ? <SubNav label="Views of this page" items={views.map((t) => (t.id === "needs-you" ? { ...t, count: waits } : t))} current={route.tab ?? ""} /> : null}
        {route.view === "jobs" && !onSearches ? <JobsPage hash={hash} /> : null}
        {onSearches ? <SearchesPage state={profile} daily={autopilot.data?.daily.limit ?? null} /> : null}
        {applying ? <ApplicationsPage key={route.tab} view={route.tab as ApplicationsView} focus={focus} tracks={tracks} onChanged={async () => void (await Promise.all([tracks.refresh(), waiting.refresh()]))} /> : null}
        {onCvs && route.tab === "base" ? <BaseCvsPage bases={bases.data} error={bases.error} onChanged={bases.refresh} /> : null}
        {onCvs && route.tab === "make" ? <MakeCvPage ready={bases.data === null || bases.data.some((b) => b.approved_version !== null)} /> : null}
        {onCvs && route.tab === "models" ? <WhoWritesPage /> : null}
        {onProfile ? (
          <div className="grid min-w-0 items-start gap-x-14 gap-y-7 lg:grid-cols-[14.5rem_minmax(0,53.75rem)]">
            <SideNav label="Parts of your profile" items={views.map((t) => (t.id === "forms" ? { ...t, count: answers.data?.pending.length ?? 0 } : t))} current={route.tab ?? ""} />
            <div className="flex min-w-0 flex-col gap-10">
              {route.tab === "forms" ? <OpenQuestions bank={answers.data} error={answers.error} onChanged={answers.refresh} /> : null}
              <ProfilePart key={route.tab} part={route.tab ?? ""} state={profile} />
              {route.tab === "forms" ? <Answers bank={answers.data} error={answers.error} onChanged={answers.refresh} /> : null}
              {route.tab === "forms" ? <KeptForYou /> : null}
              {route.tab === "documents" ? <Documents /> : null}
              {route.tab === "accounts" ? (
                <>
                  <Accounts />
                  <Mailbox />
                </>
              ) : null}
              <SaveBar state={profile} />
            </div>
          </div>
        ) : null}
        {route.view === "autopilot" ? <AutopilotPage state={autopilot} /> : null}
        {route.view === "settings" ? <SettingsPage state={autopilot} /> : null}
        </>}
      </main>
    </div>
    </PartsContext>
  )
}

export default App
