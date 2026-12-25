// The Autopilot page: its switch with the jobs it took. Every application is on the Applications page,
// and every job found on the Jobs page.

import { AutopilotSection } from "@/core/autopilot"
import { Page } from "@/ui/page"

export function AutopilotPage() {
  return (
    <Page wide>
      <AutopilotSection />
    </Page>
  )
}
