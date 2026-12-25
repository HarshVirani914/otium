// Adding a company's job board: paste an address, see what the board gives, and only then add it.

import { useState, type FormEvent } from "react"

import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { core, type BoardPreview } from "@/core/api"
import { PostingLink } from "@/core/posting-link"
import { Button } from "@/ui/button"
import { TextField } from "@/ui/field"

export function AddBoard({ onAdded }: { onAdded: () => Promise<unknown> }) {
  const [url, setUrl] = useState("")
  const [company, setCompany] = useState("")
  const [preview, setPreview] = useState<BoardPreview | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [looking, setLooking] = useState(false)

  const look = async (event: FormEvent) => {
    event.preventDefault()
    setPreview(null)
    setNotice(null)
    setLooking(true)
    try {
      setPreview(await core.previewBoard(url))
    } catch (error) {
      setNotice({ tone: "error", title: "The page was not read", text: errorText(error) })
    } finally {
      setLooking(false)
    }
  }
  const add = async () => {
    try {
      await core.addBoard(url, company)
      setNotice({ tone: "info", title: `Added ${company.trim() || "the company"}`, text: "Its jobs are read within the next minutes while Otium runs." })
      setPreview(null)
      setUrl("")
      setCompany("")
      await onAdded()
    } catch (error) {
      setNotice({ tone: "error", title: "The company was not added", text: errorText(error) })
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form onSubmit={look} className="flex flex-wrap items-end gap-2.5">
        <TextField
          name="Add a company by the address of its careers page"
          type="url"
          placeholder="https://company.example/careers"
          value={url}
          onChange={(v) => {
            setUrl(v)
            setPreview(null)
          }}
          className="min-w-0 flex-[1_1_16rem]"
        />
        <Button type="submit" disabled={looking || url.trim() === ""}>{looking ? "Looking" : "Look"}</Button>
      </form>
      <NoticeAlert notice={notice} />
      {preview ? (
        <div role="status" className="flex flex-col gap-3 rounded-2xl bg-card p-4">
          <p className="font-semibold">{preview.postings === 0 ? "No job is open there now" : `${preview.postings.toLocaleString("en")} ${preview.postings === 1 ? "job is" : "jobs are"} open there now`}</p>
          <ul className="flex flex-col gap-1.5">
            {preview.sample.map((p) => (
              <li key={p.url} className="break-words">
                {p.title} <span className="text-muted-foreground">{p.location}</span> <PostingLink url={p.url} className="text-[0.875rem]" />
              </li>
            ))}
          </ul>
          {preview.listed ? (
            <p>Otium already reads this one.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-2.5">
              <TextField name="Company name (optional)" value={company} onChange={setCompany} className="min-w-0 flex-[1_1_12rem]" />
              <Button look="primary" onClick={add}>Add this company</Button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
