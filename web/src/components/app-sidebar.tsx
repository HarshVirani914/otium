// The dashboard's navigation: one flat list, the daily pages first, what the user tells Otium
// next and the setup at the foot, above a line that says what the run is doing.

import { BotIcon, BriefcaseIcon, FilesIcon, InboxIcon, MessageSquareTextIcon, RadarIcon, SlidersHorizontalIcon, UserRoundIcon, WorkflowIcon, type LucideIcon } from "lucide-react"

import type { Run } from "@/core/api"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { ROUTES, type Route } from "@/routes"

const ICONS: Record<Route["view"], LucideIcon> = {
  workflow: WorkflowIcon,
  "needs-you": InboxIcon,
  applications: BriefcaseIcon,
  profile: UserRoundIcon,
  answers: MessageSquareTextIcon,
  uploads: FilesIcon,
  sources: RadarIcon,
  agents: BotIcon,
  settings: SlidersHorizontalIcon,
}

export function AppSidebar({ route, needsYou, run, unreachable }: { route: Route; needsYou: number; run: Run | null | undefined; unreachable: boolean }) {
  const group = (name: string, label?: string, className?: string) => (
    <SidebarGroup className={className}>
      {label ? <SidebarGroupLabel className="text-[12px] font-normal">{label}</SidebarGroupLabel> : null}
      <SidebarMenu className="gap-0.5">
        {ROUTES.filter((r) => r.group === name).map((r) => {
          const Icon = ICONS[r.view]
          const active = r.view === route.view
          return (
            <SidebarMenuItem key={r.id}>
              <SidebarMenuButton isActive={active} tooltip={r.label} className="h-8 text-[13px] text-muted-foreground data-active:text-foreground [&_svg]:size-4 [&_svg]:stroke-[1.75]" render={<a href={`#${r.id}`} aria-current={active ? "page" : undefined} />}>
                <Icon />
                <span>{r.label}</span>
              </SidebarMenuButton>
              {r.view === "needs-you" && needsYou > 0 ? <SidebarMenuBadge className="bg-warning text-warning-foreground tabular-nums">{needsYou}</SidebarMenuBadge> : null}
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <a href="#workflow" className="flex h-8 items-center gap-2 px-2">
          <svg aria-hidden viewBox="0 0 256 256" className="size-4 shrink-0">
            <path fill="#ff4d1f" d="M12.02 145.77A116 116 0 1 1 243.98 145.77ZM12.54 159.15H243.46A116 116 0 0 1 236.83 188.15H19.17A116 116 0 0 1 12.54 159.15ZM25.09 201.54H230.91A116 116 0 0 1 215.77 223.85H40.23A116 116 0 0 1 25.09 201.54Z" />
          </svg>
          <span className="text-sm font-medium group-data-[collapsible=icon]:hidden">Otium</span>
        </a>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {group("Work")}
        {group("About you", "About you")}
        {group("Setup", "Setup", "mt-auto")}
      </SidebarContent>
      <SidebarFooter className="border-t">
        <RunLine run={run} unreachable={unreachable} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

/** Whether the services answer, and what the run is doing, in one line. */
function RunLine({ run, unreachable }: { run: Run | null | undefined; unreachable: boolean }) {
  const running = run?.status === "running"
  const state = unreachable ? "Not answering" : run === undefined ? "Connecting" : running ? (run.paused ? "Run paused, model unreachable" : "Run in progress") : run?.status === "stopped" ? "Run stopped" : "No run"
  const tone = unreachable ? "bg-destructive" : run === undefined ? "bg-muted-foreground" : running && !run.paused ? "bg-primary animate-pulse motion-reduce:animate-none" : run?.paused ? "bg-warning" : "bg-muted-foreground"
  return (
    <a href="#workflow" role="status" title="Stop everything with otium stop or the menu bar item" className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring">
      <span className="grid size-4 shrink-0 place-items-center">
        <span aria-hidden className={`size-2 rounded-full ${tone}`} />
      </span>
      <span className="truncate group-data-[collapsible=icon]:hidden">{state}</span>
    </a>
  )
}
