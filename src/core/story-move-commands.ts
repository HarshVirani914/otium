// The commands that move story cards into the evidence store: see which cards are moved,
// read one beside its library sentences, propose its story, and decide on a proposal.
// Owns their inputs and who may give them: proposing is anyone's, deciding is the user's.

import { join, resolve } from "node:path";
import { z } from "zod";

import { changing, reading, type Command } from "./command.ts";
import { storyDetailShape, storyOf, storyShape } from "./evidence.ts";
import { approveProposal, cardLineShape, cardMoveOf, cardMoveShape, cardMoves, proposeStory, rejectProposal } from "./story-move.ts";

const proposal = z.number().int().positive().describe("The proposal, as get_card_move gives it.");

export const STORY_MOVE_COMMANDS: readonly Command[] = [
  reading({
    name: "list_card_moves",
    title: "Story cards to move",
    description: "Every story card and where its move into the evidence store stands: not_moved, proposed (waiting for the user) or moved (read the story with get_story).",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ cards: z.array(cardLineShape) }),
    handle: (db) => ({ cards: cardMoves(db) }),
  }),
  reading({
    name: "get_card_move",
    title: "One story card to move",
    description: "One story card's text, the library sentences written about it with their angles, the proposal waiting for it, and why the last one was rejected.",
    givenBy: "both",
    input: z.strictObject({ id: z.string().trim().min(1).max(100).describe("The card, as list_card_moves names it.") }),
    output: cardMoveShape,
    handle: (db, input, places) => cardMoveOf(db, join(resolve(places.dataDir), "library"), input.id),
  }),
  changing({
    name: "propose_story",
    // A new proposal replaces a waiting one.
    destructive: true,
    idempotent: true,
    title: "Propose a story",
    description:
      "Propose the structured story for one story card, for the user to approve; read the card with get_card_move first. Use the card's id. Split what the card says into single facts, give each number its value, meaning, basis (measured or estimate) and source (\"\" when the card does not say), keep words such as \"about\", \"co-developed\" or \"in testing\" as qualifiers. Every letter that uses a fact must repeat its qualifiers word for word, so add one only where leaving it out would overstate the work: an inexact number, shared work, unfinished or paused work, coursework, and each item of the card's qualifiers list. Not emphasis or description (\"mostly\", \"far fewer\", \"tend to\"), not where a number comes from (that is its source). Put the status of a whole piece of work on the one fact that says what it is, not on every fact. Also draft one facet for each angle the library sentences take, and copy every item of facts_i_must_not_claim into absences word for word. Write only what the card says. Refused when a number, qualifier or absence item of the card is missing.",
    givenBy: "both",
    input: z.strictObject({ story: storyShape }),
    output: z.strictObject({ proposal: z.number().int() }),
    handle: (change, input) => proposeStory(change, input.story),
  }),
  changing({
    name: "approve_story_proposal",
    destructive: false,
    idempotent: true,
    title: "Approve a proposed story",
    description: "Approve a proposed story as it is; it becomes the story's first version in the evidence store.",
    givenBy: "user",
    input: z.strictObject({ proposal }),
    output: storyDetailShape,
    handle: (change, input) => storyOf(change.db, approveProposal(change, input.proposal)),
  }),
  changing({
    name: "reject_story_proposal",
    destructive: true,
    idempotent: true,
    title: "Reject a proposed story",
    description: "Turn a proposed story down; the story card stays as it is.",
    givenBy: "user",
    input: z.strictObject({ proposal, why: z.string().trim().max(500).optional().describe("What was wrong, which the agent reads before proposing again.") }),
    output: z.strictObject({}),
    handle: (change, input) => {
      rejectProposal(change, input.proposal, input.why ?? "");
      return {};
    },
  }),
];
