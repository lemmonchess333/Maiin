/**
 * The four calculators as a visitor meets them: a link that carries its
 * figures after the `#`, boxes that take a keyboard, and the limits said
 * where they apply. Their HTML is read in `calculatorsHtml.test.tsx`: a page
 * drawn for the server leaves its router behind for the next one drawn here.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";
import CalorieTool from "@/website/tools/CalorieTool";
import MaxTool from "@/website/tools/MaxTool";
import PaceBelow from "@/website/tools/PaceBelow";
import PaceTool from "@/website/tools/PaceTool";
import PlateTool from "@/website/tools/PlateTool";

const show = (tool: React.ReactElement, address = "") => {
  window.history.replaceState(null, "", `/tools${address}`);
  return render(<MemoryRouter>{tool}</MemoryRouter>);
};
/** The one answer a calculator announces. */
const answer = () =>
  screen.getAllByRole("status").find((e) => e.tagName === "OUTPUT");
const type = (box: HTMLElement, value: string) =>
  fireEvent.change(box, { target: { value } });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  restoreRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("the pace calculator", () => {
  it("opens on the race its link carries, and its splits follow", () => {
    show(
      <>
        <PaceTool />
        <PaceBelow />
      </>,
      "#5k=22:30&next=marathon"
    );
    const time = screen.getByLabelText("Your 5K time");
    const finish = screen.getByLabelText("Finish time") as HTMLInputElement;
    expect(time).toHaveValue("22:30");
    expect(finish.value).toMatch(/^3:/);
    const before = finish.value;
    type(time, "24:00");
    expect(finish.value > before).toBe(true);
    expect(
      within(screen.getByRole("table")).getAllByText(finish.value)
    ).toHaveLength(1);
  });

  it("moves the time with the arrow keys and keeps it in the address", () => {
    show(<PaceTool />);
    const time = screen.getByLabelText("Your 10K time");
    fireEvent.keyDown(time, { key: "ArrowUp" });
    expect(time).not.toHaveValue("55:00");
    act(() => void vi.advanceTimersByTime(500));
    expect(window.location.hash).toContain("10k=");
  });

  it("says what is wrong with a time and draws no paces from it", () => {
    show(<PaceTool />);
    const time = screen.getByLabelText("Your 10K time");
    type(time, "5");
    expect(time).toHaveAttribute("aria-invalid", "true");
    expect(time).toHaveAccessibleDescription(/\w/);
    expect(screen.queryByText("What that predicts")).toBeNull();
  });
});

describe("the one-rep max", () => {
  it("stops past 15 reps", () => {
    show(<MaxTool />);
    expect(answer()).toHaveTextContent("89 to 98 kg");
    type(screen.getByRole("slider"), "16");
    expect(answer()).toHaveTextContent("No estimate");
    expect(answer()).not.toHaveTextContent(/\d+ to \d+/);
  });

  it("keeps the same weight in the other unit", () => {
    show(<MaxTool />, "#kg=100&reps=5");
    fireEvent.click(screen.getByRole("radio", { name: "lb" }));
    expect(screen.getByLabelText("The weight you lifted")).toHaveValue("220");
  });
});

describe("the calorie calculator", () => {
  it("gives nobody under 18 a number", () => {
    show(<CalorieTool />);
    type(screen.getByLabelText("Age"), "16");
    expect(answer()).toHaveTextContent("No answer yet");
    expect(screen.queryByText("Protein")).toBeNull();
  });

  it("sets no less food below a BMI of 18.5, and says so", () => {
    show(<CalorieTool />);
    type(screen.getByLabelText("Weight"), "52");
    const held = answer()?.textContent;
    fireEvent.click(screen.getByRole("radio", { name: "Lose" }));
    expect(answer()?.textContent).toBe(held);
    expect(screen.getByText(/below a BMI of 18.5/)).toBeInTheDocument();
    expect(screen.getByText("To hold your weight")).toBeInTheDocument();
  });

  it("shows no figure a sum brings in under 1,200", () => {
    show(<CalorieTool />);
    fireEvent.click(screen.getByRole("radio", { name: /Sedentary/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Female" }));
    type(screen.getByLabelText("Age"), "80");
    type(screen.getByLabelText("Height"), "140");
    type(screen.getByLabelText("Weight"), "38");
    expect(answer()).toHaveTextContent("No number here");
  });
});

describe("the plate calculator", () => {
  it("adds up plates put on by hand and takes them off", () => {
    show(<PlateTool />, "#kg=20");
    expect(answer()).toHaveTextContent("Just the bar");
    fireEvent.click(
      screen.getByRole("button", { name: "Put on a pair of 20 kg" })
    );
    expect(screen.getByLabelText("Weight on the bar")).toHaveValue("60");
    fireEvent.click(
      screen.getByRole("button", { name: /^Take off a pair of 20 kg/ })
    );
    expect(screen.getByLabelText("Weight on the bar")).toHaveValue("20");
  });

  it("names the nearest weight when the plates can’t make one", () => {
    show(<PlateTool />);
    type(screen.getByLabelText("Weight on the bar"), "81");
    expect(answer()).toHaveTextContent("These plates can’t make 81 kg.");
  });

  it("steps an lb bar by its own plates", () => {
    show(<PlateTool />, "#lb=135");
    fireEvent.click(screen.getByRole("button", { name: "5 lb more" }));
    expect(screen.getByLabelText("Weight on the bar")).toHaveValue("140");
  });
});
