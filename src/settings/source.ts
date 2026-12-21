// What a config loader reads its values from: the settings store, through its read side. Owns the
// type only; the store is in store.ts, and YAML files are read by the first-start import alone.

/** The documents the settings make up; each is the shape of one YAML file the loaders accept. */
export const DOCUMENTS = ["search", "pipeline", "companies"] as const;
export type DocumentName = (typeof DOCUMENTS)[number];

/** The read side of the settings store. */
export interface SettingsReader {
  /** The effective value of one document in the YAML file's own shape (defaults under what the user set). */
  document(name: DocumentName): Record<string, unknown>;
}

/** The document `source` holds, and where it came from, for error messages. */
export function readDocument(source: SettingsReader, name: DocumentName, kind: string): { doc: unknown; where: string } {
  return { doc: source.document(name), where: `${kind} settings` };
}
