// Where the user's own data lives (ADR 0001): one user data directory holding everything
// personal. Its layout is that of the author's earlier Resumes repository, so such a
// repository works as it is; examples/user-data is a complete one to start from.
// Owns path resolution only; it never reads the files.
// Settings: see docs/reference/settings.md.

import { join, resolve } from "node:path";

export const DEFAULT_DATA_DIR = "user";

export type DataPaths = {
  /** The user data directory. */
  dataDir: string;
  /** The kept documents laid out as files for staging; the database holds them. */
  documentsDir: string;
  /** pipeline.yml: time zone, per-site caps, pacing and the account address. */
  pipelinePath: string;
};

/** The user data paths the environment names, with the defaults under AUTOPILOT_DATA. */
export function dataPaths(env: Record<string, string | undefined>): DataPaths {
  const dataDir = env["AUTOPILOT_RESUMES"] || env["AUTOPILOT_DATA"] || DEFAULT_DATA_DIR;
  return {
    dataDir,
    documentsDir: env["AUTOPILOT_DOCUMENTS"] || join(dataDir, "documents"),
    pipelinePath: env["AUTOPILOT_PIPELINE"] || join(dataDir, "pipeline.yml"),
  };
}

/** The paths of a named data directory, whatever AUTOPILOT_DATA or AUTOPILOT_RESUMES the environment holds. */
export function userPaths(dataDir: string, env: Record<string, string | undefined>): DataPaths {
  return dataPaths({ ...env, AUTOPILOT_DATA: resolve(dataDir), AUTOPILOT_RESUMES: "" });
}
