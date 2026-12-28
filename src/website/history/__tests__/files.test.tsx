/** The files the page lists are the ones the app's own rows read and write. */
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ComingFrom from "@/website/history/ComingFrom";
import { EXPORTS, IMPORTS } from "@/website/history/files";

afterEach(cleanup);

it("reads what the app reads, from the apps it names", () => {
  const source = readFileSync(
    "src/components/settings/DataImportSection.tsx",
    "utf8"
  );
  for (const one of IMPORTS) {
    const at = source.indexOf(`label="${one.row}"`);
    expect(at, one.row).toBeGreaterThan(0);
    const row = source.slice(at, at + 300);
    for (const app of one.apps) expect(row, one.row).toContain(app);
  }
  expect(source).toContain('<SettingsGroup title="Import">');
  expect(source.match(/^\s+label="/gm)).toHaveLength(
    // And Tropos's own backup.
    IMPORTS.length + 1
  );
});

it("writes what the app writes", () => {
  const source = readFileSync(
    "src/components/settings/DataExportSection.tsx",
    "utf8"
  );
  for (const one of EXPORTS) expect(source).toContain(`label: "${one.row}"`);
});

it("marks the file for the app you pick", () => {
  const { container } = render(<ComingFrom />);
  const marked = () => container.querySelector("tr[data-on] th")?.textContent;
  expect(marked()).toBe("Runs");
  fireEvent.click(screen.getByLabelText("Cronometer"));
  expect(marked()).toBe("Meals");
});
