---
name: otium-sync-profile
description: Updates a fact in the otium profile and rebuilds the open applications so the change lands everywhere. Use when the user changes GPA, contact details, certifications, languages, logistics (location, hours, start, study end), or a project fact.
---

# Sync profile

Facts live in the profile, which the user changes on the dashboard's Profile page. A base CV
holds its own wording of them, approved by the user.

## Steps

1. Tell the user what to change on the Profile page, and which base CV bullets still carry the
   old value.
2. For each open application (`otium tracker list --status Drafting`), after the change run
   `otium cv write`, `otium cv build` and `otium cv ats-check` on its folder
   (`applications/{app}`). `write` calls the model, so ask before doing it for many. Sent
   applications are not rebuilt.

## Output

Report: the facts changed, base CVs that need a new version, applications rebuilt, and any
failed check.
