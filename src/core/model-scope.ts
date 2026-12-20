// Which run and job a model call is made for. A command that works slowly on a task sets it
// around its work, so the call records its usage under that job without every layer between
// the command and the model passing the ids along. It owns the scope; it records nothing itself.

import { AsyncLocalStorage } from "node:async_hooks";

export type ModelScope = { run?: string; job?: string };

const scope = new AsyncLocalStorage<ModelScope>();

/** Runs `work` with `of` as the scope of every model call it makes. */
export function withModelScope<T>(of: ModelScope, work: () => Promise<T>): Promise<T> {
  return scope.run(of, work);
}

/** The scope the current call runs in; empty outside a task. */
export function modelScope(): ModelScope {
  return scope.getStore() ?? {};
}
