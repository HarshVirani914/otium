// Settings: everything a user may change, in five views. Each saves to Otium's settings
// through a validated route, so a refused change saves nothing; what is rarely needed is folded.
// Secrets are written to the Keychain and never shown again.

import { VaultPage } from "@/core/vault"
import { AgentsPage } from "@/pages/agents"
import { GateSettings } from "@/pages/gate-settings"
import { MailPage } from "@/pages/mail-settings"
import { ModelPage } from "@/pages/model-settings"
import { ChangesPage } from "@/pages/settings-changes"
import { SecretsPage } from "@/pages/settings-secrets"
import { SearchSettings } from "@/pages/search-settings"
import { TopicsForm } from "@/pages/settings-topics"
import { SourcesPage } from "@/pages/sources"
import { TailoringTest } from "@/pages/tailoring-settings"
import { SETTINGS_SECTIONS } from "@/routes"
import { Fold } from "@/ui/fold"
import { Page, SubNav } from "@/ui/page"

export function SettingsPage({ tab }: { tab?: string }) {
  const section = SETTINGS_SECTIONS.find((x) => x.id === tab) ?? SETTINGS_SECTIONS[0]!
  return (
    <Page title="Settings" about={section.about}>
      <SubNav label="Settings views" items={SETTINGS_SECTIONS} current={section.id} />
      <div key={section.id} className="flex min-w-0 flex-col gap-6">
        {section.id === "search" ? <SearchSettings /> : null}
        {section.id === "sources" ? <SourcesPage /> : null}
        {section.id === "applying" ? (
          <>
            <GateSettings />
            <TopicsForm topics={["A run"]} />
            <div className="border-b">
              <Fold title="Companies you watch">
                <TopicsForm topics={["Gate"]} only={["pipeline.approval.watched_companies"]} />
              </Fold>
              <Fold title="How CVs and letters are written">
                <div className="flex flex-col gap-6">
                  <TopicsForm topics={["Tailoring"]} />
                  <TailoringTest />
                </div>
              </Fold>
              <Fold title="Notifications">
                <TopicsForm topics={["Notifications"]} />
              </Fold>
              <Fold title="Agents on this Mac">
                <AgentsPage />
              </Fold>
            </div>
          </>
        ) : null}
        {section.id === "accounts" ? (
          <>
            <Fold title="Mailbox" open>
              <MailPage />
            </Fold>
            <Fold title="Portal accounts">
              <VaultPage />
            </Fold>
            <Fold title="Keys and passwords">
              <SecretsPage />
            </Fold>
          </>
        ) : null}
        {section.id === "advanced" ? (
          <>
            <Fold title="Model endpoint">
              <ModelPage />
            </Fold>
            <Fold title="Scoring and limits">
              <TopicsForm topics={["Scoring and selection", "Discovery limits", "Caps and pacing"]} />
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
