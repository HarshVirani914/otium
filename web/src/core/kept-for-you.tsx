// The personal details Otium never fills in by itself, such as a date of birth: a form that asks for
// one waits for the user.

import { KEPT_FOR_YOU } from "@/core/autopilot-words"
import { TopicsForm } from "@/pages/settings-topics"
import { Part } from "@/ui/page"

export function KeptForYou() {
  return (
    <Part title="What it always leaves to you">
      <TopicsForm only={KEPT_FOR_YOU} />
    </Part>
  )
}
