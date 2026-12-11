// The kit's button: ui-sdk's behaviour (stays pending while an async action runs) with the
// dashboard's look. Owns the three weights a button may have.

import { Button as Base } from "@ui-sdk/react/button"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

const base =
  "inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-[6px] px-3 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-pending:opacity-60 [&_svg]:size-4"

const looks = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  secondary: "border border-input bg-transparent hover:bg-accent",
  quiet: "text-muted-foreground hover:bg-accent hover:text-foreground",
}

export function Button({ look = "secondary", className, ...props }: ComponentProps<typeof Base> & { look?: keyof typeof looks }) {
  return <Base className={cn(base, looks[look], className as string | undefined)} {...props} />
}
