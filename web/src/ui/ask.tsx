// The kit's question in place: asked once more before something that sends real applications. The
// safe answer comes first and has the focus, so that Enter never sends by accident; answered, the
// focus goes back to where it was.

import { useEffect, useRef } from "react"

import { Button } from "@/ui/button"

export function Ask({ title, text, yes, onYes, onNo }: { title: string; text: string; yes: string; onYes: () => Promise<unknown>; onNo: () => void }) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    back.current?.focus()
    return () => before?.focus()
  }, [])
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-3 rounded-3xl bg-notice p-6 text-notice-foreground">
      <h2 className="text-2xl font-bold">{title}</h2>
      <p className="max-w-[62ch]">{text}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button ref={back} className="min-h-12 border-current px-6 hover:bg-current/10" onClick={onNo}>Not yet</Button>
        <Button look="main" onClick={onYes}>{yes}</Button>
      </div>
    </div>
  )
}
