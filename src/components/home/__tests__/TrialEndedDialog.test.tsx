/**
 * TrialEndedDialog — the trial-lapse prompt says what changed, names no
 * free feature as a reason to pay, and its two exits do what they say.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import TrialEndedDialog from "../TrialEndedDialog";

afterEach(cleanup);

describe("TrialEndedDialog", () => {
  it("says what the lapse changed, and what still works", () => {
    render(
      <TrialEndedDialog targetAdapted onDismiss={vi.fn()} onKeep={vi.fn()} />
    );
    expect(
      screen.getByRole("dialog", { name: "Your free trial has ended" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your calorie target is back to the formula/)
    ).toBeInTheDocument();
    expect(screen.getByText(/work as before/)).toBeInTheDocument();
  });

  it("names no adapting target to someone whose target never adapted", () => {
    render(
      <TrialEndedDialog
        targetAdapted={false}
        onDismiss={vi.fn()}
        onKeep={vi.fn()}
      />
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Reading meals with AI is paused, for photos, labels and typed meals.Typed meals are read on your phone. Search, barcode scanning and your programme work as before."
    );
    expect(dialog.textContent).not.toMatch(/calorie target|macros/i);
  });

  it("names nothing that is free as a reason to pay", () => {
    // Performance insights, the PI and the week's verdict are free (Sub2).
    // The old copy promised "performance insights" for subscribing.
    const { container } = render(
      <TrialEndedDialog targetAdapted onDismiss={vi.fn()} onKeep={vi.fn()} />
    );
    expect(container.textContent).not.toMatch(/performance|insight|verdict/i);
  });

  it("Keep Pro and Not now each fire their own handler, once", () => {
    const onDismiss = vi.fn();
    const onKeep = vi.fn();
    render(
      <TrialEndedDialog targetAdapted onDismiss={onDismiss} onKeep={onKeep} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep Pro" }));
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it("takes focus, keeps it, and treats Escape as Not now", () => {
    const onDismiss = vi.fn();
    render(
      <TrialEndedDialog targetAdapted onDismiss={onDismiss} onKeep={vi.fn()} />
    );
    const dialog = screen.getByRole("dialog", {
      name: "Your free trial has ended",
    });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("never says typed meals work as before, since AI no longer reads them", () => {
    render(
      <TrialEndedDialog
        targetAdapted={false}
        onDismiss={vi.fn()}
        onKeep={vi.fn()}
      />
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/paused, for photos, labels and typed/);
    expect(dialog.textContent).not.toMatch(/typing[^.]*as before/i);
  });

  it("names the macros only where Pro moved them", () => {
    render(
      <TrialEndedDialog
        targetAdapted={false}
        macrosShifted
        onDismiss={vi.fn()}
        onKeep={vi.fn()}
      />
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Your macros are the same every day again."
    );
  });

  it("a race plan past its first week: paused, and not everything works as before", () => {
    render(
      <TrialEndedDialog
        targetAdapted
        racePlan={{ state: "locked", race: "marathon" }}
        onDismiss={vi.fn()}
        onKeep={vi.fn()}
      />
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Your calorie target is back to the formula’s number. Your marathon plan is paused. Race day and recovery stay free."
    );
    expect(dialog).toHaveTextContent(
      "Search, barcode scanning, lifting and free runs work as before."
    );
    expect(dialog.textContent).not.toMatch(/programme/i);
  });

  it("a race plan still in its first week: says when it stops being free", () => {
    // The dialog shows once, and the plan locks on the Monday after it.
    render(
      <TrialEndedDialog
        targetAdapted={false}
        racePlan={{ state: "first_week", race: "marathon" }}
        onDismiss={vi.fn()}
        onKeep={vi.fn()}
      />
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Your marathon plan is free until the end of its first week. After that it is part of Pro. Race day and recovery stay free."
    );
    expect(dialog.textContent).not.toMatch(/programme|plan is paused/i);
  });

  it("Home sends Keep Pro to the offer page, tagged as the trial-end entry, and says what became of the race plan", () => {
    // Home owns the wiring (the surface slot, the one-time flag, the
    // navigate), and no Home suite stages the trial surface — so pin the
    // destination at source. `/upgrade` alone would land on the plans
    // untagged: the funnel could not tell this entry from any other.
    const home = readFileSync(
      resolve(__dirname, "../../../pages/Home.tsx"),
      "utf8"
    );
    const start = home.indexOf("<TrialEndedDialog");
    const block = home.slice(start, home.indexOf("</AnimatePresence>", start));
    expect(start).toBeGreaterThan(0);
    expect(block).toMatch(/racePlan=\{racePlanAfterPro\(/);
    expect(block).toMatch(/navigate\("\/upgrade\?from=trial_end"\)/);
    expect(block).not.toMatch(/navigate\("\/upgrade"\)/);
  });

  it("tapping the backdrop dismisses", () => {
    const onDismiss = vi.fn();
    render(
      <TrialEndedDialog targetAdapted onDismiss={onDismiss} onKeep={vi.fn()} />
    );
    // The shared dialog's backdrop: the layer behind the panel.
    const backdrop = document.querySelector('[role="presentation"]');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
