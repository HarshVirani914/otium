import { useEffect, useState } from "react"
import { flushSync } from "react-dom"
import { core } from "@/core/api"
import { Answers } from "@/core/answers-page"
import { CoreNeedsYou } from "@/core/needs-you"
import { usePoll } from "@/lib/use-poll"
import { ApplicationsPage } from "@/pages/applications"
import { BaseCvsPage } from "@/pages/base-cvs"
import { JobsPage } from "@/pages/jobs"
import { MakeCvPage } from "@/pages/make-cv"
import { ProfilePage } from "@/pages/profile"
import { SettingsPage } from "@/pages/settings"
import { AutopilotPage } from "@/pages/autopilot"
import { UploadsPage } from "@/pages/uploads"
import { NAV, routeFromHash, viewsOf } from "@/routes"
import { SkyHeader } from "@/sky/header"
import { Page, SubNav } from "@/ui/page"

const POLL_MS = 5000

/** Changes the page with a cross-fade where the browser has View Transitions and motion is welcome. */
function changePage(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  if (doc.startViewTransition && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) doc.startViewTransition(() => flushSync(update))
  else update()
}

// A notification's click opens #job=<id>: that job, among those that need the user.
const jobFromHash = (): string | null => {
  const m = /^#job=(.+)$/.exec(window.location.hash)
  return m?.[1] ? decodeURIComponent(m[1]) : null
}

export function App() {
  const [hash, setHash] = useState(window.location.hash)
  const route = routeFromHash(hash)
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
  const autopilot = usePoll(core.autopilot, POLL_MS)

  const waits = waiting.data?.jobs.length ?? 0
  const views = viewsOf(route.view)

  useEffect(() => {
    document.title = `${NAV.find((n) => n.view === route.view)?.label} | Otium`
  }, [route.view])

  return (
    <div className="flex min-h-svh flex-col">
      <SkyHeader route={route} autopilot={autopilot.data} unreachable={autopilot.error !== null} waiting={waits} />
      <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-4.5 pb-10 sm:px-10" style={{ viewTransitionName: "main" }}>
        {views.length > 0 ? <SubNav label="Views of this page" items={views.map((t) => (t.id === "needs-you" ? { ...t, count: waits } : t))} current={route.tab ?? ""} /> : null}
        {route.view === "jobs" ? <JobsPage hash={hash} /> : null}
        {route.view === "applications" && route.tab === "all" ? <ApplicationsPage /> : null}
        {route.view === "applications" && route.tab === "needs-you" ? <CoreNeedsYou jobs={waiting.data?.jobs ?? null} error={waiting.error} focus={focus} onDecided={waiting.refresh} /> : null}
        {route.view === "cvs" ? <Page>{route.tab === "make" ? <MakeCvPage /> : <BaseCvsPage />}</Page> : null}
        {route.view === "profile" ? (
          <Page>
            {/* Kept mounted so that unsaved changes survive a look at another view. */}
            <div hidden={route.tab !== "about"}>
              <ProfilePage />
            </div>
            {route.tab === "answers" ? <Answers /> : null}
            {route.tab === "documents" ? <UploadsPage /> : null}
          </Page>
        ) : null}
        {route.view === "autopilot" ? <AutopilotPage /> : null}
        {route.view === "settings" ? <SettingsPage tab={route.tab ?? ""} /> : null}
      </main>
    </div>
  )
}

export default App
