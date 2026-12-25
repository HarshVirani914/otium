// The passwords of portal accounts while they are on screen or on their way to the clipboard. One is
// fetched only when the user asks to see or copy it, and hides again by itself. Nothing else in the
// dashboard may fetch one.

import { useEffect, useState } from "react"

import { vault } from "@/api"

/** How long a shown password stays on screen. */
export const SHOW_MS = 30_000

/** The password new sites sign up with, in place of a site's name. */
export const FIXED = "fixed password"

const fetchOne = async (which: string): Promise<string> => (await (which === FIXED ? vault.fixedLogin() : vault.vaultLogin(which))).password

export function usePasswords() {
  const [shown, setShown] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    if (Object.keys(shown).length === 0) return
    const timer = window.setTimeout(() => setShown({}), SHOW_MS)
    return () => window.clearTimeout(timer)
  }, [shown])

  const attempt = async (work: () => Promise<void>) => {
    try {
      await work()
      setFailed(null)
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }
  const copyText = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(what)
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000)
  }

  return {
    shown,
    /** What was just copied: "password <site>" or "address <site>". */
    copied,
    failed,
    show: (...which: string[]) =>
      attempt(async () => {
        const got = await Promise.all(which.map(async (w) => [w, await fetchOne(w)] as const))
        setShown((s) => ({ ...s, ...Object.fromEntries(got) }))
      }),
    hide: (...which: string[]) => setShown((s) => Object.fromEntries(Object.entries(s).filter(([w]) => !which.includes(w)))),
    copy: (which: string) => attempt(async () => copyText(`password ${which}`, await fetchOne(which))),
    copyAddress: (which: string, address: string) => attempt(() => copyText(`address ${which}`, address)),
  }
}
