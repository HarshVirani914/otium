// The choice of the dashboard's look, kept in this browser. What each means is the theme provider's.

import { useTheme, type Theme } from "@/components/theme-provider"
import { Segments } from "@/ui/segments"

const LOOKS: { value: Theme; label: string }[] = [
  { value: "day", label: "Follows the day" },
  { value: "system", label: "Same as my Mac" },
  { value: "light", label: "Always light" },
  { value: "dark", label: "Always dark" },
]

export function LookField() {
  const { theme, setTheme } = useTheme()
  return <Segments label="Look" value={theme} options={LOOKS} onChange={(look) => setTheme(look as Theme)} />
}
