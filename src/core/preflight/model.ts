// Preflight check: a model endpoint and at least one model are named, for an agent that has no model
// of its own. It does not call the endpoint: a model that is unreachable is waited for.

import { modelEnv, modelNames } from "../../config/model-env.ts";
import type { Check } from "./check.ts";

export const model: Check = {
  name: "model",
  fix: "Set model.api and model.models in the dashboard (Settings) or with `otium init model`.",
  run({ env, agent }) {
    // Only Hermes thinks through the model proxy; "none" may still be a Hermes the user starts.
    if (agent !== "hermes" && agent !== "none" && agent !== "") return;
    const missing = [...(modelEnv(env, "API") ? [] : ["model.api"]), ...(modelNames(env, "MODELS").length > 0 ? [] : ["model.models"])];
    if (missing.length > 0) throw new Error(`Not set: ${missing.join(", ")}`);
  },
};
