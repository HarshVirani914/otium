// Today, the dashboard's home: Autopilot with the jobs it took, and the applications asked for
// by hand. Every job found is on the Jobs page.

import { AskedApplications } from "@/core/asked-applications"
import { AutopilotSection } from "@/core/autopilot"
import { Page } from "@/ui/page"

export function TodayPage() {
  return (
    <Page wide title="Today" about="What Otium is applying to">
      <AutopilotSection />
      <AskedApplications />
    </Page>
  )
}
