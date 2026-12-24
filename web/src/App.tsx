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
import { TodayPage } from "@/pages/today"
import { UploadsPage } from "@/pages/uploads"
import { AppSidebar } from "@/components/app-sidebar"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { PROFILE_TABS, routeFromHash } from "@/routes"
import { Page, SubNav } from "@/ui/page"

const POLL_MS = 5000

/** Changes the page with a cross-fade where the browser has View Transitions and motion is welcome. */
function changePage(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  if (doc.startViewTransition && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) doc.startViewTransition(() => flushSync(update))
  else update()
}

// A notification's click opens #job=<id>: that job, in Needs you.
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

  return (
    <SidebarProvider>
      <AppSidebar route={route} needsYou={waiting.data?.jobs.length ?? 0} autopilot={autopilot.data} unreachable={autopilot.error !== null} />
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center border-b px-4 md:hidden">
          <SidebarTrigger className="-ml-1" />
        </header>
        <div className="flex min-w-0 flex-1 flex-col gap-6 p-4 md:p-8" style={{ viewTransitionName: "main" }}>
          {route.view === "today" ? <TodayPage /> : null}
          {route.view === "jobs" ? <JobsPage hash={hash} /> : null}
          {route.view === "make-cv" ? <MakeCvPage /> : null}
          {route.view === "needs-you" ? <CoreNeedsYou jobs={waiting.data?.jobs ?? null} error={waiting.error} focus={focus} onDecided={waiting.refresh} /> : null}
          {route.view === "applications" ? <ApplicationsPage /> : null}
          {route.view === "profile" ? (
            <Page title="Profile" about="Every CV and cover letter is written from this">
              <SubNav label="Profile views" items={PROFILE_TABS} current={route.tab ?? "about"} />
              {/* Kept mounted so that unsaved changes survive a look at another tab. */}
              <div hidden={route.tab !== "about"}>
                <ProfilePage />
              </div>
              {route.tab === "base-cvs" ? <BaseCvsPage /> : null}
              {route.tab === "answers" ? <Answers /> : null}
              {route.tab === "documents" ? <UploadsPage /> : null}
            </Page>
          ) : null}
          {route.view === "settings" ? <SettingsPage tab={route.tab} /> : null}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

export default App
