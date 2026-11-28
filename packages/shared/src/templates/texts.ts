// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TemplateId, TemplateLanguage } from "../domain/template.js";

// The words of the templates (domain/template.ts), in German and English. They stand in the shared package beside the
// words of the methods, for the same reason: the Worker titles the fields when it makes them and writes the export,
// and the app shows the same words on `/neu` and on the wall.
//
// All of it is our own wording (PLAN.md 7.2, no. 36). No template carries the name or the text of a third party's
// canvas or method: „Geschäftsidee auf einer Seite“ is our own structure of seven fields, not a „Business Model
// Canvas“ or a „Lean Canvas“ (docs/recherche-methoden.md); „Stärken, Schwächen, Chancen, Risiken“ says in its
// description that it is a structure for collecting and no analysis. Every field has a title (a group's title, at
// most 60 characters) and one line of what belongs there (`prompt`), which an empty field shows inside it and which
// goes to the AI with the title when the moderation lets it put notes into the fields.

export interface TemplateTexts {
  name: string;
  /** One sentence: what the template is for. Shown with its name wherever it is chosen. */
  short: string;
  /** Its fields by their key: the title, and one line of what belongs there. */
  fields: Readonly<Record<string, { title: string; prompt: string }>>;
}

export const TEMPLATE_TEXTS: Readonly<Record<TemplateLanguage, Readonly<Record<TemplateId, TemplateTexts>>>> = {
  de: {
    staerken: {
      name: "Stärken, Schwächen, Chancen, Risiken",
      short:
        "Vier Felder zum Sammeln, was intern trägt oder bremst und was von außen hilft oder droht. Eine Struktur zum Sammeln, keine Analyse.",
      fields: {
        strengths: { title: "Stärken", prompt: "Was können wir gut, worauf können wir bauen?" },
        weaknesses: { title: "Schwächen", prompt: "Wo hakt es bei uns, was fehlt uns?" },
        opportunities: { title: "Chancen", prompt: "Was von außen könnte uns helfen?" },
        risks: { title: "Risiken", prompt: "Was von außen könnte uns schaden?" },
      },
    },
    problem: {
      name: "Problem, Ursachen, Folgen, Lösungen",
      short: "Ein Problem von links nach rechts: was es ist, woher es kommt, was es auslöst und was dagegen hilft.",
      fields: {
        problem: { title: "Problem", prompt: "Was genau ist das Problem, in einem Satz?" },
        causes: { title: "Ursachen", prompt: "Warum entsteht es, was steckt dahinter?" },
        effects: { title: "Folgen", prompt: "Was passiert, wenn es bleibt, und für wen?" },
        solutions: { title: "Lösungen", prompt: "Was könnte helfen, auch kleine Schritte?" },
      },
    },
    ziel: {
      name: "Ziel, Hindernisse, Ressourcen, Nächste Schritte",
      short:
        "Vom Ziel zum ersten Schritt: was erreicht werden soll, was im Weg steht, was hilft und was als Nächstes kommt.",
      fields: {
        goal: { title: "Ziel", prompt: "Was wollen wir erreichen, und woran merken wir es?" },
        obstacles: { title: "Hindernisse", prompt: "Was steht uns im Weg?" },
        resources: { title: "Ressourcen", prompt: "Was haben wir schon: Menschen, Wissen, Zeit, Geld?" },
        next: { title: "Nächste Schritte", prompt: "Was tun wir als Erstes, und wer?" },
      },
    },
    stakeholder: {
      name: "Beteiligte nach Einfluss und Interesse",
      short:
        "Vier Felder: wer viel oder wenig Einfluss und viel oder wenig Interesse hat, und wie ihr sie jeweils einbindet.",
      fields: {
        satisfy: {
          title: "Viel Einfluss, wenig Interesse",
          prompt: "Wer kann viel bewegen, hat aber wenig Interesse? Zufriedenstellen.",
        },
        involve: {
          title: "Viel Einfluss, viel Interesse",
          prompt: "Wer kann viel bewegen und will mitreden? Eng einbinden.",
        },
        watch: {
          title: "Wenig Einfluss, wenig Interesse",
          prompt: "Wer ist kaum betroffen und kann wenig bewegen? Im Blick behalten.",
        },
        inform: {
          title: "Wenig Einfluss, viel Interesse",
          prompt: "Wer ist betroffen, kann aber wenig bewegen? Gut informieren.",
        },
      },
    },
    geschaeftsidee: {
      name: "Geschäftsidee auf einer Seite",
      short:
        "Sieben Felder für eine Idee: für wen, welches Problem, welche Lösung, welcher Nutzen, Wege, Kosten, Einnahmen.",
      fields: {
        customers: { title: "Kundschaft", prompt: "Für wen ist es? Wer zahlt, wer nutzt es?" },
        problem: { title: "Problem", prompt: "Welches Problem hat diese Kundschaft heute?" },
        solution: { title: "Lösung", prompt: "Was bieten wir an, in einfachen Worten?" },
        benefit: { title: "Nutzen", prompt: "Was ist danach besser als vorher?" },
        channels: { title: "Kanäle", prompt: "Wie erfährt die Kundschaft davon, wie kommt es zu ihr?" },
        costs: { title: "Kosten", prompt: "Was kostet es uns, einmalig und laufend?" },
        revenue: { title: "Einnahmen", prompt: "Wofür zahlt wer, wie viel und wie oft?" },
      },
    },
    retro: {
      name: "Rückblick: Gut, Schlecht, Idee, Danke",
      short: "Vier Felder für einen Rückblick: was gut lief, was nicht, was ihr ausprobieren wollt und wem ihr dankt.",
      fields: {
        good: { title: "Gut", prompt: "Was lief gut und soll bleiben?" },
        bad: { title: "Schlecht", prompt: "Was lief nicht gut oder hat gestört?" },
        idea: { title: "Idee", prompt: "Was wollen wir nächstes Mal ausprobieren?" },
        thanks: { title: "Danke", prompt: "Wem möchtest du wofür danken?" },
      },
    },
  },
  en: {
    staerken: {
      name: "Strengths, weaknesses, opportunities, risks",
      short:
        "Four fields to collect what carries or holds you back inside, and what helps or threatens from outside. A structure for collecting, not an analysis.",
      fields: {
        strengths: { title: "Strengths", prompt: "What are we good at, what can we build on?" },
        weaknesses: { title: "Weaknesses", prompt: "Where do we struggle, what are we missing?" },
        opportunities: { title: "Opportunities", prompt: "What from outside could help us?" },
        risks: { title: "Risks", prompt: "What from outside could harm us?" },
      },
    },
    problem: {
      name: "Problem, causes, effects, solutions",
      short:
        "A problem from left to right: what it is, where it comes from, what it leads to and what helps against it.",
      fields: {
        problem: { title: "Problem", prompt: "What exactly is the problem, in one sentence?" },
        causes: { title: "Causes", prompt: "Why does it arise, what lies behind it?" },
        effects: { title: "Effects", prompt: "What happens if it stays, and to whom?" },
        solutions: { title: "Solutions", prompt: "What could help, small steps included?" },
      },
    },
    ziel: {
      name: "Goal, obstacles, resources, next steps",
      short:
        "From the goal to the first step: what you want to reach, what stands in the way, what helps and what comes next.",
      fields: {
        goal: { title: "Goal", prompt: "What do we want to reach, and how will we notice?" },
        obstacles: { title: "Obstacles", prompt: "What stands in our way?" },
        resources: { title: "Resources", prompt: "What do we have already: people, knowledge, time, money?" },
        next: { title: "Next steps", prompt: "What do we do first, and who?" },
      },
    },
    stakeholder: {
      name: "People involved by influence and interest",
      short:
        "Four fields: who has much or little influence and much or little interest, and how you involve each of them.",
      fields: {
        satisfy: {
          title: "Much influence, little interest",
          prompt: "Who can move a lot but cares little? Keep them satisfied.",
        },
        involve: {
          title: "Much influence, much interest",
          prompt: "Who can move a lot and wants a say? Involve them closely.",
        },
        watch: {
          title: "Little influence, little interest",
          prompt: "Who is barely affected and can move little? Keep an eye on them.",
        },
        inform: {
          title: "Little influence, much interest",
          prompt: "Who is affected but can move little? Keep them well informed.",
        },
      },
    },
    geschaeftsidee: {
      name: "Business idea on one page",
      short:
        "Seven fields for an idea: for whom, which problem, which solution, which benefit, channels, costs, revenue.",
      fields: {
        customers: { title: "Customers", prompt: "Who is it for? Who pays, who uses it?" },
        problem: { title: "Problem", prompt: "Which problem do these customers have today?" },
        solution: { title: "Solution", prompt: "What do we offer, in plain words?" },
        benefit: { title: "Benefit", prompt: "What is better afterwards than before?" },
        channels: { title: "Channels", prompt: "How do customers hear of it, how does it reach them?" },
        costs: { title: "Costs", prompt: "What does it cost us, once and ongoing?" },
        revenue: { title: "Revenue", prompt: "Who pays for what, how much and how often?" },
      },
    },
    retro: {
      name: "Retrospective: good, bad, idea, thanks",
      short: "Four fields for a retrospective: what went well, what did not, what to try and whom you thank.",
      fields: {
        good: { title: "Good", prompt: "What went well and should stay?" },
        bad: { title: "Bad", prompt: "What did not go well or got in the way?" },
        idea: { title: "Idea", prompt: "What do we want to try next time?" },
        thanks: { title: "Thanks", prompt: "Whom would you like to thank, and for what?" },
      },
    },
  },
};

/** The words of a template in a language. */
export function templateTexts(language: TemplateLanguage, templateId: TemplateId): TemplateTexts {
  return TEMPLATE_TEXTS[language][templateId];
}

/** A field's title and prompt, or null: the template has no such field (a wall stored a key a later build dropped). */
export function templateField(
  language: TemplateLanguage,
  templateId: TemplateId,
  key: string,
): { title: string; prompt: string } | null {
  return TEMPLATE_TEXTS[language][templateId].fields[key] ?? null;
}
