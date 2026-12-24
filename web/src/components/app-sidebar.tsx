// The dashboard's navigation: the pages in one flat list, Settings at the foot, above a line
// that says what Autopilot is doing.

import { BriefcaseIcon, FilePlusIcon, InboxIcon, SearchIcon, SlidersHorizontalIcon, SunriseIcon, UserRoundIcon, type LucideIcon } from "lucide-react"

import type { Autopilot } from "@/core/api"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { ROUTES, type Route } from "@/routes"

const ICONS: Record<Route["view"], LucideIcon> = {
  today: SunriseIcon,
  jobs: SearchIcon,
  "needs-you": InboxIcon,
  "make-cv": FilePlusIcon,
  applications: BriefcaseIcon,
  profile: UserRoundIcon,
  settings: SlidersHorizontalIcon,
}

export function AppSidebar({ route, needsYou, autopilot, unreachable }: { route: Route; needsYou: number; autopilot: Autopilot | null; unreachable: boolean }) {
  const group = (routes: Route[], className?: string) => (
    <SidebarGroup className={className}>
      <SidebarMenu className="gap-0.5">
        {routes.map((r) => {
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
        <a href="#today" className="flex h-8 items-center gap-2 px-2">
          <svg aria-hidden viewBox="0 0 256 256" className="size-4 shrink-0">
            <path fill="#ff4d1f" d="M12.02 145.77A116 116 0 1 1 243.98 145.77ZM12.54 159.15H243.46A116 116 0 0 1 236.83 188.15H19.17A116 116 0 0 1 12.54 159.15ZM25.09 201.54H230.91A116 116 0 0 1 215.77 223.85H40.23A116 116 0 0 1 25.09 201.54Z" />
          </svg>
          <span className="text-sm font-medium group-data-[collapsible=icon]:hidden">Otium</span>
        </a>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {group(ROUTES.filter((r) => r.view !== "settings"))}
        {group(ROUTES.filter((r) => r.view === "settings"), "mt-auto")}
      </SidebarContent>
      <SidebarFooter className="border-t">
        <StateLine autopilot={autopilot} unreachable={unreachable} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

/** Whether the services answer, and whether Otium is applying, in one line. */
function StateLine({ autopilot: a, unreachable }: { autopilot: Autopilot | null; unreachable: boolean }) {
  const active = a !== null && (a.on || a.now)
  const state = unreachable ? "Not answering" : a === null ? "Connecting" : !active ? "Autopilot is off" : a.waits ? "Autopilot waits" : a.practice ? "Autopilot practises" : "Autopilot is on"
  const tone = unreachable ? "bg-destructive" : !active ? "bg-muted-foreground" : a.waits ? "bg-warning" : "bg-primary"
  return (
    <a href="#today" role="status" title="Stop everything with otium stop or the menu bar item" className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring">
      <span className="grid size-4 shrink-0 place-items-center">
        <span aria-hidden className={`size-2 rounded-full ${tone}`} />
      </span>
      <span className="truncate group-data-[collapsible=icon]:hidden">{state}</span>
    </a>
  )
}
