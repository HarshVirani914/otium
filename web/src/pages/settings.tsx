// Settings: everything a user may change, in five views. Each saves to Otium's settings
// through a validated route, so a refused change saves nothing; what is rarely needed is folded.
// Secrets are written to the Keychain and never shown again.

import { LookField } from "@/components/look-field"
import { ModelTest } from "@/core/model-test"
import { VaultPage } from "@/core/vault"
import { AgentsPage } from "@/pages/agents"
import { MailPage } from "@/pages/mail-settings"
import { ModelPage } from "@/pages/model-settings"
import { ChangesPage } from "@/pages/settings-changes"
import { SecretsPage } from "@/pages/settings-secrets"
import { SearchSettings } from "@/pages/search-settings"
import { TopicsForm } from "@/pages/settings-topics"
import { SourcesPage } from "@/pages/sources"
import { Fold } from "@/ui/fold"
import { Page } from "@/ui/page"

export function SettingsPage({ tab }: { tab: string }) {
  return (
    <Page>
      <div key={tab} className="flex min-w-0 flex-col gap-6">
        {tab === "search" ? <SearchSettings /> : null}
        {tab === "sources" ? <SourcesPage /> : null}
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
        {tab === "accounts" ? (
          <>
            <Fold title="Mailbox" open>
              <MailPage />
            </Fold>
            <Fold title="Who reads a confirmation mail">
              <div className="flex flex-col gap-6">
                <TopicsForm topics={["Mailbox"]} only={["models.mail", "models.mail_model"]} />
                <ModelTest role="mail" name="the mail reader" />
              </div>
            </Fold>
            <Fold title="Portal accounts">
              <VaultPage />
            </Fold>
            <Fold title="Keys and passwords">
              <SecretsPage />
            </Fold>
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
            <Fold title="Scoring and limits">
              <TopicsForm topics={["Scoring and selection", "Reading limits", "Caps and pacing"]} />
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
