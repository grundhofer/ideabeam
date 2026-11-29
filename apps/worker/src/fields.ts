// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { arrange, modelSetting, type ArrangeRun } from "@ideabeam/arrange";
import {
  arrangeEstimate,
  FIELDS_MIN_NOTES,
  WALL_DAILY_RUNS,
  type ArrangeError,
  type ArrangeLanguage,
  type FieldsResponse,
} from "@ideabeam/shared";
import { askOf, refusal, wallKey } from "./arrange.js";
import { dailyNeurons } from "./rate-limiter.js";
import type { WallRoom } from "./wall-room.js";
import { limiterStub } from "./wall-stub.js";

// „In Felder ordnen“, the Worker's part (PLAN.md 7.2, no. 36): a proposal that puts the notes that lie in no locked
// group into the fields of the wall's template, worked out by Workers AI. The way of „Ordnen“ (src/arrange.ts), with
// two differences: the wall hands out its fields beside its notes (`fieldsInput`), and the run asks no themes, the
// fields are its themes (packages/arrange, fields.ts). The wall's runs and the AI's budget are counted as for
// „Ordnen“; the estimate before the run is the one of „Ordnen“, which holds a call for the themes this run does not
// make, so it never reserves too little. The Durable Object never calls the AI: this request waits, not the wall.

/** What the route answers: a proposal with the fields its groups are, or why there is none. */
export type FieldsOutcome = { status: 200; body: FieldsResponse } | { status: number; body: ArrangeError };

const hundredths = (neurons: number) => Math.round(neurons * 100) / 100;

/** A refusal with the status „Ordnen“ gives it. */
export const refused = (body: ArrangeError): FieldsOutcome => ({ status: refusal(body).status, body });

/** A proposal for the wall's fields, or why there is none: the wall answers for the token, the step and its fields
 *  and hands out its notes; the counter is asked; only then is the AI called; what it used is booked. */
export async function proposeFieldsFor(
  env: Env,
  wallId: string,
  wall: DurableObjectStub<WallRoom>,
  adminToken: string,
  language: ArrangeLanguage,
): Promise<FieldsOutcome> {
  const input = await wall.fieldsInput(adminToken);
  if (input.kind === "missing") return refused({ error: "WALL_NOT_FOUND" });
  if (input.kind === "refused") return refused({ error: input.code });
  if (input.notes.length < FIELDS_MIN_NOTES) {
    return refused({ error: "NOTHING_TO_ARRANGE", notes: input.notes.length, min: FIELDS_MIN_NOTES });
  }
  const model = modelSetting(env.ARRANGE_MODEL);
  const asked = askOf(env, model);
  if (asked === null) return refused({ error: "AI_UNAVAILABLE" });

  const limiter = limiterStub(env);
  const grant = await limiter.reserveArrange(await wallKey(wallId), arrangeEstimate(input.notes.length), {
    neurons: dailyNeurons(env),
    runs: WALL_DAILY_RUNS,
  });
  if (!grant.granted) {
    return refused({
      error: grant.why === "budget" ? "AI_BUDGET_SPENT" : "WALL_RUNS_SPENT",
      resetsAt: grant.resetsAt,
    });
  }

  const fields = input.fields.map((field) => ({ title: field.title, description: field.prompt }));
  let run: ArrangeRun;
  try {
    run = await arrange({ question: input.question, notes: input.notes, language, fields }, asked.ask, asked.timing);
  } catch (error) {
    await limiter.bookArrange(grant.reservation, 0, false);
    throw error;
  }
  await limiter.bookArrange(grant.reservation, run.usage.neurons, run.ok);
  if (!run.ok) return refused({ error: asked.refused() ? "AI_BUDGET_SPENT" : "AI_FAILED" });
  return {
    status: 200,
    body: {
      proposal: run.proposal,
      // the field's group for each group of the proposal, in its order
      fieldIds: (run.fields ?? []).map((at) => input.fields[at]?.groupId ?? ""),
      cost: {
        neurons: hundredths(run.usage.neurons),
        calls: run.usage.calls,
        inputTokens: run.usage.inputTokens,
        outputTokens: run.usage.outputTokens,
      },
      partial: run.unanswered > 0,
      runsLeft: grant.runsLeft,
      model: asked.name,
    },
  };
}
