// Settings: everything a user may change, in five views. Each saves to Otium's settings
// through a validated route, so a refused change saves nothing; what is rarely needed is folded.
// Secrets are written to the Keychain and never shown again.

import { useState, type ReactNode } from "react"
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible"
import { ChevronRightIcon } from "lucide-react"

import { VaultPage } from "@/core/vault"
import { AgentsPage } from "@/pages/agents"
import { MailPage } from "@/pages/mail-settings"
import { ModelPage } from "@/pages/model-settings"
import { ChangesPage } from "@/pages/settings-changes"
import { SecretsPage } from "@/pages/settings-secrets"
import { TopicsForm } from "@/pages/settings-topics"
import { SourcesPage } from "@/pages/sources"
import { TailoringTest } from "@/pages/tailoring-settings"
import { SETTINGS_SECTIONS } from "@/routes"
import { Page, SubNav } from "@/ui/page"

export function SettingsPage({ tab }: { tab?: string }) {
  const section = SETTINGS_SECTIONS.find((x) => x.id === tab) ?? SETTINGS_SECTIONS[0]!
  return (
    <Page title="Settings" about={section.about}>
      <SubNav label="Settings views" items={SETTINGS_SECTIONS} current={section.id} />
      <div key={section.id} className="flex min-w-0 flex-col gap-6">
        {section.id === "search" ? <TopicsForm topics={["What to look for", "Places and language", "Dealbreakers and match"]} /> : null}
        {section.id === "sources" ? (
          <>
            <SourcesPage />
            <Fold title="Job board searches and reading options">
              <TopicsForm topics={["Job boards", "Company boards"]} />
            </Fold>
          </>
        ) : null}
        {section.id === "applying" ? (
          <>
            <TopicsForm topics={["A run", "Gate", "Tailoring", "Notifications"]} />
            <Fold title="Test the writing models">
              <TailoringTest />
            </Fold>
            <Fold title="Agents on this Mac">
              <AgentsPage />
            </Fold>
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

/** A part of a view that stays closed until wanted: it loads when first opened and keeps what was typed. */
function Fold({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(open ?? false)
  return (
    <Collapsible defaultOpen={open} onOpenChange={(o) => o && setSeen(true)} className="border-t pt-2">
      <CollapsibleTrigger className="group flex h-8 w-full items-center gap-2 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground transition-transform group-data-[open]:rotate-90" />
        {title}
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted={seen} className="pt-4">{children}</CollapsiblePanel>
    </Collapsible>
  )
}
