// The kit's fold: a part of a page that stays closed until wanted. It loads when first opened
// and keeps what was typed after it is closed again.

import { useState, type ReactNode } from "react"
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible"
import { ChevronRightIcon } from "lucide-react"

export function Fold({ title, aside, open, plain, children }: { title: ReactNode; aside?: ReactNode; open?: boolean; /** Without a line above, for a fold inside a row. */ plain?: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(open ?? false)
  return (
    <Collapsible defaultOpen={open} onOpenChange={(o) => o && setSeen(true)} className={plain ? "" : "border-t"}>
      <CollapsibleTrigger className="group flex min-h-10 w-full items-center gap-2 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[open]:rotate-90" />
        <span className="min-w-0 flex-1">{title}</span>
        {aside ? <span className="shrink-0 text-[0.875rem] font-normal text-muted-foreground">{aside}</span> : null}
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted={seen} className="pt-2 pb-4">{children}</CollapsiblePanel>
    </Collapsible>
  )
}
