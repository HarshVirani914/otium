// What stands in place of a page whose part of Otium is switched off.

import type { Part } from "@/routes"

const SAYS: Record<Part, { title: string; kept: string }> = {
  search: { title: "Finding jobs is switched off", kept: "The jobs found so far and your saved searches are kept." },
  tailor: { title: "Writing CVs and letters is switched off", kept: "Your base CVs and everything written so far are kept." },
  apply: { title: "Sending applications is switched off", kept: "Your applications are kept, and nothing is sent." },
}

export function SwitchedOff({ part }: { part: Part }) {
  return (
    <section className="flex max-w-3xl flex-col items-start gap-3 rounded-3xl bg-card p-7">
      <h2 className="text-[1.75rem] leading-tight font-bold">{SAYS[part].title}</h2>
      <p>{SAYS[part].kept}</p>
      <a href="#settings" className="inline-flex min-h-12 items-center rounded-full bg-primary px-6 font-semibold text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2">Open Settings to switch it on</a>
    </section>
  )
}
