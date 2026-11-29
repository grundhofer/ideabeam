// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { modelSetting, summarise, type SummaryRun } from "@ideabeam/arrange";
import {
  arrangeEstimate,
  WALL_DAILY_RUNS,
  type ArrangeError,
  type ArrangeLanguage,
  type SummaryResponse,
} from "@ideabeam/shared";
import { askOf, refusal, wallKey } from "./arrange.js";
import { dailyNeurons } from "./rate-limiter.js";
import type { WallRoom } from "./wall-room.js";
import { limiterStub } from "./wall-stub.js";

// „Zusammenfassen“, the Worker's part (PLAN.md 7.2, no. 39): a summary of the wall's groups, written by Workers AI.
// The way of „Ordnen“ (src/arrange.ts): the wall answers for the token and the step and hands out what may be
// summarised (`summaryInput`: the question, the groups that hold notes with their titles and their notes' texts, never
// a name); the counter is asked; only then is the AI called; what it used is booked. It counts one of the wall's runs
// and against the AI's budget like „Ordnen“. The estimate before the run is the one of „Ordnen“ for as many notes: a
// summary reads every note once and writes far less than a run of „Ordnen“ reads, so it never reserves too little.
// The Durable Object never calls the AI: this request waits, not the wall. Nothing is stored: the summary goes back to
// the moderation's browser and is on no wall until the moderation takes it over (`admin.summary.set`).

/** What the route answers: a summary, or why there is none. */
export type SummaryOutcome = { status: 200; body: SummaryResponse } | { status: number; body: ArrangeError };

const hundredths = (neurons: number) => Math.round(neurons * 100) / 100;

/** A refusal with the status „Ordnen“ gives it. */
export const refusedSummary = (body: ArrangeError): SummaryOutcome => ({ status: refusal(body).status, body });

/** A summary of the wall, or why there is none. */
export async function proposeSummaryFor(
  env: Env,
  wallId: string,
  wall: DurableObjectStub<WallRoom>,
  adminToken: string,
  language: ArrangeLanguage,
): Promise<SummaryOutcome> {
  const input = await wall.summaryInput(adminToken);
  if (input.kind === "missing") return refusedSummary({ error: "WALL_NOT_FOUND" });
  if (input.kind === "refused") return refusedSummary({ error: input.code });
  const model = modelSetting(env.ARRANGE_MODEL);
  const asked = askOf(env, model);
  if (asked === null) return refusedSummary({ error: "AI_UNAVAILABLE" });

  const notes = input.groups.reduce((sum, group) => sum + group.notes.length, 0);
  const limiter = limiterStub(env);
  const grant = await limiter.reserveArrange(await wallKey(wallId), arrangeEstimate(notes), {
    neurons: dailyNeurons(env),
    runs: WALL_DAILY_RUNS,
  });
  if (!grant.granted) {
    return refusedSummary({
      error: grant.why === "budget" ? "AI_BUDGET_SPENT" : "WALL_RUNS_SPENT",
      resetsAt: grant.resetsAt,
    });
  }

  let run: SummaryRun;
  try {
    run = await summarise(
      {
        question: input.question,
        language,
        groups: input.groups.map((group) => ({ title: group.title, notes: group.notes.map((note) => note.text) })),
      },
      asked.ask,
      asked.timing,
    );
  } catch (error) {
    await limiter.bookArrange(grant.reservation, 0, false);
    throw error;
  }
  await limiter.bookArrange(grant.reservation, run.usage.neurons, run.ok);
  if (!run.ok) return refusedSummary({ error: asked.refused() ? "AI_BUDGET_SPENT" : "AI_FAILED" });
  const { texts } = run;
  return {
    status: 200,
    body: {
      summary: {
        overall: texts.overall,
        // each group's sentences under its id, in the order of the list; a group the AI said nothing of is left out
        groups: input.groups.flatMap((group, at) => {
          const text = texts.groups[at];
          return text === null || text === undefined ? [] : [{ groupId: group.groupId, text }];
        }),
        fingerprint: input.fingerprint,
      },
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
