// The dialog of „Zusammenfassen“ in jsdom (components/SummaryDialog.tsx, PLAN.md 7.2, no. 39), on the real store of a
// run: a failure that follows the waiting in the open dialog moves the focus to „Schließen“, which the dialog's sentence
// describes; Escape discards an untouched preview at once, an edited one only after a question, whose first action
// goes back to the texts as they were. The whole run in a real browser: tests/summary.spec.ts.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { useSummary, type Summarising } from "../store/summary";
import { SummaryDialog } from "./SummaryDialog";

const GROUP = "a".repeat(32);
const TITLES = new Map([[GROUP, "Zeit"]]);
const PREVIEW: Summarising = {
  is: "preview",
  draft: { overall: "Das Team will Zeit.", groups: [{ groupId: GROUP, text: "Ruhige Zeit." }] },
  fingerprint: "0".repeat(14),
};

beforeEach(() => {
  // jsdom has no modal dialog: a dialog opens and closes by its attribute here, until the page is cleaned up
  const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  const had = { showModal: proto.showModal, close: proto.close };
  onTestFinished(() => {
    Object.assign(proto, had);
  });
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  useSummary.getState().reset();
});

/** The dialog as the wall shows it, on the store; `closed` hears of every close. */
function Shown({ closed }: { closed(was: Summarising["is"]): void }) {
  const { summarising, edit } = useSummary();
  return (
    <SummaryDialog
      open={summarising.is !== "idle"}
      summarising={summarising}
      titles={TITLES}
      keyOf={null}
      providerName={(id) => id}
      leftOut={0}
      onStart={() => undefined}
      onEdit={edit}
      onTake={() => true}
      onClose={() => {
        closed(summarising.is);
        useSummary.getState().close();
      }}
    />
  );
}

function show(start: Summarising) {
  useSummary.setState({ summarising: start });
  const closed = vi.fn();
  render(
    <MemoryRouter>
      <Shown closed={closed} />
    </MemoryRouter>,
  );
  return closed;
}

const dialog = () => document.getElementById("app-dlg-summary") as HTMLDialogElement;
const escape = () => fireEvent(dialog(), new Event("cancel", { cancelable: true }));

test("a failure after the waiting moves the focus to „Schließen“, described by why there is no summary", async () => {
  show({ is: "running", since: Date.now(), groups: 1, notes: 2, provider: null });
  const cancel = screen.getByRole("button", { name: "Abbrechen" });
  cancel.focus();
  act(() => useSummary.setState({ summarising: { is: "failed", failure: { code: "AI_FAILED" } } }));
  const close = screen.getByRole("button", { name: "Schließen" });
  await waitFor(() => expect(document.activeElement).toBe(close));
  const text = document.getElementById("app-dlg-summary-text")?.textContent ?? "";
  expect(text).not.toBe("");
  expect(close.getAttribute("aria-describedby")).toBe("app-dlg-summary-text");
  // the sentence a screen reader reads with the button: the dialog's own
  expect(screen.getByRole("button", { name: "Schließen", description: text })).toBe(close);
});

test("Escape discards an untouched preview at once", () => {
  const closed = show(PREVIEW);
  escape();
  expect(closed).toHaveBeenCalledWith("preview");
  expect(useSummary.getState().summarising).toEqual({ is: "idle" });
});

test("Escape after a change asks first; „Weiter bearbeiten“ goes back to the texts, „Verwerfen“ lets them go", async () => {
  const closed = show(PREVIEW);
  fireEvent.change(screen.getByLabelText("Die ganze Wand"), { target: { value: "Von Hand verbessert." } });
  escape();
  expect(closed).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Änderungen verwerfen?" })).toBeTruthy();
  expect(dialog().open).toBe(true);
  // back: the texts as they were changed, the focus in the first field
  fireEvent.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
  const overall = screen.getByLabelText<HTMLTextAreaElement>("Die ganze Wand");
  expect(overall.value).toBe("Von Hand verbessert.");
  await waitFor(() => expect(document.activeElement).toBe(overall));
  expect(dialog().open).toBe(true);
  // Escape on the question is back to the texts too
  escape();
  escape();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Die ganze Wand").value).toBe("Von Hand verbessert.");
  expect(closed).not.toHaveBeenCalled();
  // asked again, and discarded
  escape();
  fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
  expect(closed).toHaveBeenCalledWith("preview");
  expect(useSummary.getState().summarising).toEqual({ is: "idle" });
});

test("„Verwerfen“ of the preview itself discards an edited preview without a question", () => {
  const closed = show(PREVIEW);
  fireEvent.change(screen.getByLabelText("Die ganze Wand"), { target: { value: "Geändert." } });
  fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
  expect(closed).toHaveBeenCalledWith("preview");
});
