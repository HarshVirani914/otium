// The form for one of the user's PDFs: the name the employer sees, the language of the
// applications that get it and the role types that get it. Owns the fields; the command checks them.

import { useState, type FormEvent } from "react"

import { Choice } from "@/components/choice"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { DocumentFile } from "@/core/api"

const ROLE_TYPES = ["werkstudent", "internship", "thesis", "full-time", "part-time", "freelance", "unknown"]

export type DocumentInput = { file: string; name: string; language: "en" | "de" | "any"; role_types: string[] }

export function DocumentForm({ document, busy, onSave, onCancel }: { document: DocumentFile; busy: boolean; onSave: (input: DocumentInput) => void; onCancel: () => void }) {
  const [name, setName] = useState(document.name)
  const [language, setLanguage] = useState<"en" | "de" | "any">(document.language ?? "any")
  const [roles, setRoles] = useState(document.roleTypes ?? [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSave({ file: document.file, name: name.trim(), language, role_types: roles })
  }
  return (
    <form onSubmit={submit} aria-label={`Settings of ${document.file}`} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <FieldGroup className="gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="document-name">Name the employer sees</FieldLabel>
            <Input id="document-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="document-language">Sent with</FieldLabel>
            <Choice
              id="document-language"
              className="w-full"
              value={language}
              onChange={(v) => setLanguage(v as typeof language)}
              options={[{ value: "any", label: "every application" }, { value: "en", label: "English applications only" }, { value: "de", label: "German applications only" }]}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel id="document-roles">Only for these role types</FieldLabel>
          <ToggleGroup multiple variant="outline" size="sm" className="flex-wrap" aria-labelledby="document-roles" value={roles} onValueChange={(v: string[]) => setRoles(v)}>
            {ROLE_TYPES.map((r) => (
              <ToggleGroupItem key={r} value={r}>{r}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>With none picked, every job gets it.</FieldDescription>
        </Field>
      </FieldGroup>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>Save</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
