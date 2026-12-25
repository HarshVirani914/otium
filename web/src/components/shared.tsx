// Loading a view's data once, and what the view shows while it loads or when it could not.

import { useCallback, useEffect, useState } from "react"
import { OctagonXIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"

/** Loads `fn` once and on reload(); keeps the last data while reloading. */
export function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    try {
      setData(await fn())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [fn])
  useEffect(() => {
    void reload()
  }, [reload])
  return { data, error, reload }
}

export function LoadState({ error, loading }: { error: string | null; loading: boolean }) {
  if (error)
    return (
      <Alert variant="destructive">
        <OctagonXIcon />
        <AlertTitle>Could not load this view</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  if (loading)
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  return null
}
