// Clearing applications out of the list: archive, restore, and delete for good as a second
// step. Owns those three commands. The ledger entry always stays, so that no run applies to
// the role again; only the user gives these.

import { z } from "zod";

import type { FolderFailure } from "./application-folders.ts";
import { archive, remove, restore } from "./by-hand.ts";
import { changing, type Command } from "./command.ts";
import { applicationEntry, ledgerJob, markDeleted, type LedgerJob } from "./ledger.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./runs.ts";

const input = z.strictObject({
  job_ids: z.array(z.string()).min(1).max(500).describe('The applications, for example ["job-3"].'),
  reason: z.string().trim().max(500).optional().describe("Why, kept with the event."),
});

const output = z.strictObject({
  jobs: z.array(z.string()).describe("The applications this was done to."),
  errors: z.array(z.strictObject({ job_id: z.string(), message: z.string() })).describe("Those left as they were, because their folder could not be moved or deleted."),
});

type Act = (c: Change, dataDir: string, targets: LedgerJob[]) => { errors: FolderFailure[] };

/** Does `act` one application at a time, so that one folder in the way does not hold back the rest. */
function each(c: Change, dataDir: string, ids: string[], act: Act, then: (id: string) => void = () => {}): z.infer<typeof output> {
  // All are checked before the first folder moves: a refusal rolls the database back, not the disk.
  const targets = [...new Set(ids)].map((id) => applicationEntry(c.db, id));
  const jobs: string[] = [];
  const errors: z.infer<typeof output>["errors"] = [];
  for (const target of targets) {
    const failed = act(c, dataDir, [target]).errors[0];
    if (failed) errors.push({ job_id: target.id, message: failed.message });
    else {
      then(target.id);
      jobs.push(target.id);
    }
  }
  return { jobs, errors };
}

function removal(name: string, title: string, description: string, handle: (c: Change, dataDir: string, ids: string[]) => object): Command {
  return changing({
    name,
    title,
    description,
    givenBy: "user",
    input,
    output,
    before: (places) => places.dataDir,
    handle: (change, given, dataDir) => handle(change, dataDir, given.job_ids),
  });
}

export const applicationRemovalCommands: Command[] = [
  removal(
    "archive_applications",
    "Archive applications",
    "Take applications off the list. Their folders move to applications/_archive/; restore_applications brings them back.",
    (c, dataDir, ids) => each(c, dataDir, ids, archive),
  ),
  removal("restore_applications", "Restore applications", "Bring archived applications back to the list, with their folders.", (c, dataDir, ids) =>
    each(c, dataDir, ids, restore),
  ),
  removal(
    "delete_applications",
    "Delete applications for good",
    "Delete archived applications: their folders, contacts, notes and dates are gone and cannot be brought back. The ledger still remembers the role, so that no run applies to it again. Refused for one that is not archived.",
    (c, dataDir, ids) => {
      for (const id of ids) {
        if (!ledgerJob(c.db, id).archived) throw new Refusal(`Job ${id} is not archived: archive it first.`);
      }
      return each(c, dataDir, ids, remove, (id) => markDeleted(c, id));
    },
  ),
];
