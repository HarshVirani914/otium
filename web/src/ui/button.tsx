// The kit's button: ui-sdk's behaviour (stays pending while an async action runs) with the
// dashboard's look. Owns the weights a button may have; `main` is for the one
// action a view is there for, and no more than one of them shows at a time.

import { Button as Base } from "@ui-sdk/react/button"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

const base =
  "inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 data-pending:opacity-60 [&_svg]:size-4"

const looks = {
  main: "min-h-12 bg-sun px-6 text-base font-bold text-sun-foreground hover:bg-[color-mix(in_oklch,var(--sun),white_14%)]",
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  secondary: "border-2 border-foreground bg-transparent hover:bg-accent",
  quiet: "px-3 hover:bg-accent",
}

export function Button({ look = "secondary", className, ...props }: ComponentProps<typeof Base> & { look?: keyof typeof looks }) {
  return <Base className={cn(base, looks[look], className as string | undefined)} {...props} />
}
