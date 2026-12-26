// CVs, Base CVs: every base CV with where it stands, and the open one as a sheet of paper beside
// the list, to read, reword, approve or take out of use; and having another drafted. The words are
// cv-words.ts's; what a base CV may hold and who may approve it is the service's.

import { useEffect, useRef, useState } from "react"

import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type BaseCv, type ProfileAbout } from "@/core/api"
import { CvEdit } from "@/core/cv-edit"
import { CvGerman } from "@/core/cv-german"
import { CvPaper } from "@/core/cv-paper"
import { detailOf, firstOpen, germanSaid, wordOf, type Listed } from "@/core/cv-words"
import { useWide } from "@/lib/use-wide"
import { cn } from "@/lib/utils"
import { Button } from "@/ui/button"
import { TagField, TextField } from "@/ui/field"
import { moveRows } from "@/ui/rows"
import { Segments } from "@/ui/segments"

export function BaseCvsPage({ bases, error, onChanged }: { bases: Listed[] | null; error: string | null; onChanged: () => Promise<void> }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [base, setBase] = useState<BaseCv | null>(null)
  const [about, setAbout] = useState<ProfileAbout | null>(null)
  const [doing, setDoing] = useState<"draft" | "edit" | "stop" | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [notice, setNotice] = useState("")
  const [lang, setLang] = useState<"en" | "de">("en")
  const wide = useWide()
  const sheet = useRef<HTMLDivElement>(null)

  // What opened first stays open once it is approved and another one waits.
  const id = openId ?? (bases ? firstOpen(bases)?.id : undefined) ?? null
  const listed = bases?.find((b) => b.id === id)
  useEffect(() => {
    if (id && !openId) setOpenId(id)
  }, [id, openId])

  const version = listed?.latest_version
  const status = listed?.latest_status
  const writtenAt = listed?.at
  useEffect(() => {
    if (!id) return
    let wanted = true
    core.baseCv(id).then((b) => wanted && setBase(b), (e) => wanted && setFailed(errorText(e)))
    return () => {
      wanted = false
    }
  }, [id, version, status, writtenAt])
  useEffect(() => {
    // The sheet reads without the name when the profile cannot be had.
    core.profileAbout().then(setAbout, () => {})
  }, [])

  const act = async (work: () => Promise<unknown>, said: string) => {
    try {
      await work()
      setFailed(null)
      setNotice(said)
      setDoing(null)
      await onChanged()
    } catch (e) {
      setFailed(errorText(e))
    }
  }
  const pick = (which: string) => {
    setOpenId(which)
    setDoing(null)
    setNotice("")
    setFailed(null)
    if (!wide) sheet.current?.scrollIntoView({ block: "start" })
  }

  if (!bases) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />
  const shown = base?.id === id ? base : null
  // A yes is for the draft on the sheet, so there is none to give while a newer one loads.
  const readable = shown !== null && shown.version === version && shown.at === writtenAt
  const editing = doing === "edit" && shown !== null
  const inGerman = shown !== null && lang === "de" && shown.content.german.length > 0
  return (
    <div className="grid min-w-0 items-start gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        {bases.length > 0 ? (
          <ul aria-label="Base CVs" onKeyDown={moveRows} className="flex flex-col gap-0.5">
            {bases.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  data-row
                  // Words that are being changed would be lost with a look at another one.
                  disabled={editing && b.id !== id}
                  aria-current={b.id === id ? "true" : undefined}
                  onClick={() => pick(b.id)}
                  className="flex min-h-21 w-full cursor-pointer items-center gap-4 rounded-[1.125rem] px-4 py-3 text-left text-sm outline-none transition-colors hover:bg-card focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 aria-[current=true]:bg-secondary"
                >
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block font-heading text-[1.375rem] leading-tight font-bold">{b.family}</span>
                    <span className={cn("block text-muted-foreground", b.id === id && "text-foreground")}>{detailOf(b, new Date())}</span>
                  </span>
                  <span className={cn("shrink-0 font-bold", b.latest_status === "draft" && "on-notice rounded-full bg-notice px-3 py-1 text-notice-foreground")}>{wordOf(b)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {listed && !editing && doing !== "draft" ? <Actions listed={listed} readable={readable} asking={doing === "stop"} onAsk={(on) => setDoing(on ? "stop" : null)}
          onApprove={() => act(() => core.approveBase(shown!), `Otium may write from ${listed.family} from now on.`)}
          onStop={() => act(() => core.retireBase(listed.id), `Otium writes nothing from ${listed.family} any more.`)}
          onEdit={() => { setNotice(""); setDoing("edit") }}
          onDraft={() => { setNotice(""); setDoing("draft") }} /> : null}
        <div role="status" className="empty:hidden">{notice}</div>
        {failed ? <p role="alert" className="break-words text-destructive">{failed}</p> : null}
        {bases.length === 0 || doing === "draft" ? <Draft first={bases.length === 0} onClose={() => setDoing(null)} onDrafted={async (which, dropped) => {
          await onChanged()
          pick(which)
          setNotice(dropped > 0 ? `Drafted. ${dropped === 1 ? "One line was" : `${dropped} lines were`} left out because nothing in your profile backs ${dropped === 1 ? "it" : "them"}.` : "Drafted. Read it through, then approve it.")
        }} /> : null}
      </div>
      <div ref={sheet} className="min-w-0 scroll-mt-4">
        {shown && !editing && shown.status !== "retired" ? (
          <German base={shown} readable={readable} lang={inGerman ? "de" : "en"} onLang={setLang} onWritten={(written) => act(async () => { setBase(written); setLang("de") }, written.german_missing.length > 0 ? "Otium could not put every line into German without changing a number. Word the rest yourself." : "Written in German. Read it through, then approve it.")} />
        ) : null}
        {editing && inGerman ? (
          <CvGerman key={`${shown.id} ${shown.version}`} base={shown} onClose={() => setDoing(null)} onSaved={(saved) => act(async () => setBase(saved), "Saved. Read it through, then approve it.")} />
        ) : editing ? (
          <CvEdit key={`${shown.id} ${shown.version}`} base={shown} onClose={() => setDoing(null)} onSaved={(saved) => act(async () => setBase(saved), "Saved. Read it through, then approve it.")} />
        ) : shown ? (
          <CvPaper base={shown} about={about} lang={inGerman ? "de" : "en"} />
        ) : id && !failed ? <Skeleton className="h-120" /> : null}
      </div>
    </div>
  )
}

function German({ base, readable, lang, onLang, onWritten }: { base: BaseCv; readable: boolean; lang: "en" | "de"; onLang: (lang: "en" | "de") => void; onWritten: (base: BaseCv) => Promise<void> }) {
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { said, action } = germanSaid(base)
  const write = async () => {
    setWriting(true)
    setError(null)
    try {
      await onWritten(await core.translateBase(base.id, base.version))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setWriting(false)
    }
  }
  return (
    <div className="mb-4 flex flex-col items-start gap-2.5 text-sm">
      {base.content.german.length > 0 ? <Segments label="Language of the page" value={lang} options={[{ value: "en", label: "English" }, { value: "de", label: "German" }]} onChange={(v) => onLang(v === "de" ? "de" : "en")} /> : null}
      <p className="max-w-[56ch] text-muted-foreground">{said}</p>
      {action ? <Button className="min-h-12 px-6" disabled={writing || !readable} onClick={write}>{writing ? "Being written" : action}</Button> : null}
      <div role="status" className="empty:hidden">{writing ? "Otium is writing. This can take a few minutes." : null}</div>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
    </div>
  )
}

function Actions({ listed, readable, asking, onAsk, onApprove, onStop, onEdit, onDraft }: { listed: Listed; /** Whether the sheet shows the newest version. */ readable: boolean; asking: boolean; onAsk: (on: boolean) => void; onApprove: () => Promise<void>; onStop: () => Promise<void>; onEdit: () => void; onDraft: () => void }) {
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asking) keep.current?.focus()
  }, [asking])
  const draft = listed.latest_status === "draft"
  const used = listed.approved_version !== null
  if (asking) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="max-w-[56ch]">Otium stops writing from “{listed.family}”.{draft ? " The new draft stays." : " To use it again, have it drafted anew and approve that."}</p>
        <div className="flex flex-wrap gap-2.5">
          <Button ref={keep} className="min-h-12 px-6" onClick={() => onAsk(false)}>Keep it in use</Button>
          <Button className="min-h-12 px-6" onClick={onStop}>Stop using it</Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        {draft ? <Button look="main" disabled={!readable} onClick={onApprove}>Approve this one</Button> : null}
        {listed.latest_status !== "retired" ? <Button className="min-h-12 px-6" onClick={onEdit}>Change the wording</Button> : null}
        {used ? <Button look="quiet" className="min-h-12 underline" onClick={() => onAsk(true)}>Take back my yes</Button> : null}
        <Button look="quiet" className="min-h-12 underline" onClick={onDraft}>Draft another</Button>
      </div>
      <p className="max-w-[56ch]">{draft ? "Read it through. Otium uses it only after your yes." : used ? "Otium may use this one by itself." : "Otium does not use this one. Draft it again under the same name to start over."}</p>
    </div>
  )
}

function Draft({ first, onDrafted, onClose }: { first: boolean; onDrafted: (id: string, dropped: number) => Promise<void>; onClose: () => void }) {
  const [family, setFamily] = useState("")
  const [titles, setTitles] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  const draft = async () => {
    setWriting(true)
    setError(null)
    try {
      const { id, dropped } = await core.draftBase(family.trim(), titles)
      await onDrafted(id, dropped)
    } catch (e) {
      setError(errorText(e))
      setWriting(false)
    }
  }
  return (
    <form
      aria-label="Draft a base CV"
      className="flex flex-col gap-4 rounded-3xl bg-card p-5 text-sm sm:p-7"
      onSubmit={(e) => {
        e.preventDefault()
        if (family.trim() && !writing) void draft()
      }}
    >
      <div>
        <h2 className="text-2xl leading-tight font-bold">{first ? "Start with one kind of job" : "Draft another"}</h2>
        <p className="mt-1 max-w-[60ch] text-muted-foreground">Otium drafts a CV for it from <a className="underline" href="#profile">your profile</a>, and only from what stands there. You read it, change what you like and approve it once.</p>
      </div>
      <TextField name="Kind of job" value={family} onChange={setFamily} placeholder="AI engineer" />
      <TagField name="Titles it may use as a headline" values={titles} onChange={setTitles} placeholder="AI Engineer, then press Enter" />
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" look={first ? "main" : "primary"} className="min-h-12 px-6" disabled={family.trim() === "" || writing}>{writing ? "Being drafted" : "Draft it"}</Button>
        {first ? null : <Button className="min-h-12 px-6" disabled={writing} onClick={onClose}>Cancel</Button>}
      </div>
      <div role="status" className="empty:hidden">{writing ? "Otium is writing. This can take a few minutes." : null}</div>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
    </form>
  )
}
