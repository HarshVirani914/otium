// Settings: everything a user may change, in two views. Each saves to Otium's settings
// through a validated route, so a refused change saves nothing; what is rarely needed is folded.
// Secrets are written to the Keychain and never shown again.

import { LookField } from "@/components/look-field"
import { PORTAL_CAPS } from "@/core/search-words"
import { AgentsPage } from "@/pages/agents"
import { ModelPage } from "@/pages/model-settings"
import { ChangesPage } from "@/pages/settings-changes"
import { SecretsPage } from "@/pages/settings-secrets"
import { TopicsForm } from "@/pages/settings-topics"
import { Fold } from "@/ui/fold"
import { Page } from "@/ui/page"

export function SettingsPage({ tab }: { tab: string }) {
  return (
    <Page>
      <div key={tab} className="flex min-w-0 flex-col gap-6">
        {tab === "applying" ? (
          <>
            <TopicsForm topics={["Autopilot", "Following up"]} />
            <div className="border-b">
              <Fold title="Notifications">
                <TopicsForm topics={["Notifications"]} />
              </Fold>
              <Fold title="Agents on this Mac">
                <div className="flex flex-col gap-6">
                  <TopicsForm topics={["Agent"]} />
                  <AgentsPage />
                </div>
              </Fold>
            </div>
          </>
        ) : null}
        {tab === "advanced" ? (
          <>
            <Fold title="Look" open>
              <LookField />
            </Fold>
            <Fold title="Model endpoint">
              <ModelPage />
            </Fold>
            <Fold title="Limits">
              <TopicsForm topics={["Caps and pacing"]} skip={PORTAL_CAPS} />
            </Fold>
            <Fold title="Keys and passwords">
              <SecretsPage />
            </Fold>
            <Fold title="Change history">
              <ChangesPage />
            </Fold>
          </>
        ) : null}
      </div>
    </Page>
  )
}
