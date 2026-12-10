// Settings, Tailoring, under the two choices: a test button each for the writer and the judge that
// sends one short prompt and shows the answer or why there is none (or that the judge is off), and a
// note when both are the same model. It tests what is saved; the choices themselves are drawn by settings-topics.tsx.

import { useState } from "react"
import { ZapIcon } from "lucide-react"

import { control } from "@/api"
import { Frame, NoticeAlert, Well, errorText, type Notice } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { usePoll } from "@/lib/use-poll"

type Role = "writer" | "judge"

const NAMES: Record<Role, string> = { writer: "Writer", judge: "Judge" }

export function TailoringTest() {
  // Polled, so a save in the form above is reflected without a reload.
  const view = usePoll(control.tailoring, 3000)
  if (!view.data) return view.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the models", text: view.error }} /> : null
  return (
    <>
      {view.data.note ? <NoticeAlert notice={{ tone: "info", title: "One model for both", text: view.data.note }} /> : null}
      <Frame title="Try them">
        <Well>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">Sends one short prompt to the saved model. A first answer can take a minute or two.</p>
            {view.data.models.map((m) => (
              <Test key={`${m.role} ${m.label}`} role={m.role} label={m.label} />
            ))}
          </div>
        </Well>
      </Frame>
    </>
  )
}

function Test({ role, label }: { role: Role; label: string }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Notice>(null)

  const test = async () => {
    setBusy(true)
    setResult(null)
    try {
      const r = await control.testTailoring(role)
      setResult(
        r.ok
          ? { tone: "info", title: `${NAMES[role]} answered in ${((r.ms ?? 0) / 1000).toFixed(1)} s`, text: r.answer ?? "" }
          : r.reason === "off"
            ? { tone: "info", title: `The ${role} is off`, text: r.error ?? "" }
            : { tone: "error", title: `${NAMES[role]} did not answer`, text: r.error ?? "No answer." },
      )
    } catch (e) {
      setResult({ tone: "error", title: "That did not work", text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled={busy} onClick={() => void test()}>
          {busy ? <Spinner data-icon="inline-start" /> : <ZapIcon data-icon="inline-start" />}
          Test the {role}
        </Button>
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
      <NoticeAlert notice={result} />
    </div>
  )
}
