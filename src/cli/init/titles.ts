// The setup steps, in order, and their titles.

export const STEPS = ["tools", "agents", "data", "you", "cv", "search", "mail", "model", "passwords", "notifications", "finish"] as const;
export type StepId = (typeof STEPS)[number];

export const TITLES: Record<StepId, string> = {
  tools: "Tools",
  agents: "Your agents",
  data: "Your data folder",
  you: "About you",
  cv: "Your CV and experience",
  search: "What you are looking for",
  mail: "Mailbox for portal accounts",
  model: "Model endpoint",
  passwords: "Portal passwords",
  notifications: "Notifications and schedule",
  finish: "Finish",
};
