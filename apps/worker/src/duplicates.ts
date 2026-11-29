// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { findDuplicates, modelSetting, type DuplicatesRun } from "@ideabeam/arrange";
import {
  arrangeEstimate,
  DUPLICATES_MIN_NOTES,
  WALL_DAILY_RUNS,
  type ArrangeError,
  type ArrangeLanguage,
  type DuplicatesResponse,
} from "@ideabeam/shared";
import { askOf, refusal, wallKey } from "./arrange.js";
import { dailyNeurons } from "./rate-limiter.js";
import type { WallRoom } from "./wall-room.js";
import { limiterStub } from "./wall-stub.js";

// „Doppelte Zettel erkennen“, the Worker's part (PLAN.md 7.2, no. 41): which notes of a wall say the same, worked out
// by Workers AI. The way of „Ordnen“ (src/arrange.ts): the wall answers for the token and the step and hands out the
// notes that may be merged (`duplicatesInput`: every note seen by everybody, none that carries a vote, a record or a
// sheet; id and text, never who wrote it); the counter is asked for one of the wall's runs and the neurons; only then
// is the AI called, once (packages/arrange, duplicates.ts); what it used is booked. The estimate is the one of
// „Ordnen“, which holds more calls than this one, so it never reserves too little. Nothing is stored but the count:
// the sets go back to the moderation's browser, and nothing is merged until it says so over its socket.

/** What the route answers: the sets, or why there are none. */
export type DuplicatesOutcome = { status: 200; body: DuplicatesResponse } | { status: number; body: ArrangeError };

const hundredths = (neurons: number) => Math.round(neurons * 100) / 100;

/** A refusal with the status „Ordnen“ gives it. */
export const refusedDuplicates = (body: ArrangeError): DuplicatesOutcome => ({ status: refusal(body).status, body });

/** The sets of notes that say the same, or why there are none. */
export async function proposeDuplicatesFor(
  env: Env,
  wallId: string,
  wall: DurableObjectStub<WallRoom>,
  adminToken: string,
  language: ArrangeLanguage,
): Promise<DuplicatesOutcome> {
  const input = await wall.duplicatesInput(adminToken);
  if (input.kind === "missing") return refusedDuplicates({ error: "WALL_NOT_FOUND" });
  if (input.kind === "refused") return refusedDuplicates({ error: input.code });
  if (input.notes.length < DUPLICATES_MIN_NOTES) {
    return refusedDuplicates({ error: "NOTHING_TO_ARRANGE", notes: input.notes.length, min: DUPLICATES_MIN_NOTES });
  }
  const model = modelSetting(env.ARRANGE_MODEL);
  const asked = askOf(env, model);
  if (asked === null) return refusedDuplicates({ error: "AI_UNAVAILABLE" });

  const limiter = limiterStub(env);
  const grant = await limiter.reserveArrange(await wallKey(wallId), arrangeEstimate(input.notes.length), {
    neurons: dailyNeurons(env),
    runs: WALL_DAILY_RUNS,
  });
  if (!grant.granted) {
    return refusedDuplicates({
      error: grant.why === "budget" ? "AI_BUDGET_SPENT" : "WALL_RUNS_SPENT",
      resetsAt: grant.resetsAt,
    });
  }

  let run: DuplicatesRun;
  try {
    run = await findDuplicates({ question: input.question, notes: input.notes, language }, asked.ask, asked.timing);
  } catch (error) {
    await limiter.bookArrange(grant.reservation, 0, false);
    throw error;
  }
  await limiter.bookArrange(grant.reservation, run.usage.neurons, run.ok);
  if (!run.ok) return refusedDuplicates({ error: asked.refused() ? "AI_BUDGET_SPENT" : "AI_FAILED" });
  return {
    status: 200,
    body: {
      sets: run.sets,
      cost: {
        neurons: hundredths(run.usage.neurons),
        calls: run.usage.calls,
        inputTokens: run.usage.inputTokens,
        outputTokens: run.usage.outputTokens,
      },
      runsLeft: grant.runsLeft,
      model: asked.name,
    },
  };
}
