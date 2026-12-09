import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import {
  __resetRememberedHeightsForTests,
  useRememberedHeight,
} from "../useRememberedHeight";

/** A block that is `height` px tall where it is drawn, or its
 *  placeholder, which says the height it was given. */
function Block({
  name,
  height,
  loading,
  keepFor,
}: {
  name: string | null;
  height?: number;
  loading: boolean;
  keepFor?: string;
}) {
  const remembered = useRememberedHeight(name, { keepFor });
  if (loading)
    return <div data-testid="placeholder">{remembered.height ?? "none"}</div>;
  return (
    <div
      ref={(element) => {
        // jsdom lays nothing out: give the block the height under test.
        if (element && height !== undefined)
          Object.defineProperty(element, "offsetHeight", {
            configurable: true,
            value: height,
          });
        remembered.measure(element);
      }}
    />
  );
}

afterEach(() => {
  __resetRememberedHeightsForTests();
  localStorage.clear();
  window.innerWidth = 1024;
});

describe("useRememberedHeight", () => {
  it("has nothing the first time a block is drawn", () => {
    const { getByTestId } = render(<Block name="hero:a:day" loading />);
    expect(getByTestId("placeholder")).toHaveTextContent("none");
  });

  it("gives the placeholder the height the block last had", () => {
    const first = render(
      <Block name="hero:a:day" height={212} loading={false} />
    );
    first.unmount();
    const { getByTestId } = render(<Block name="hero:a:day" loading />);
    expect(getByTestId("placeholder")).toHaveTextContent("212");
  });

  it("keeps heights apart by key: another day starts with none", () => {
    render(<Block name="hero:a:monday" height={212} loading={false} />);
    const { getByTestId } = render(<Block name="hero:a:tuesday" loading />);
    expect(getByTestId("placeholder")).toHaveTextContent("none");
  });

  it("does not remember a block that has no height yet", () => {
    render(<Block name="hero:a:day" height={0} loading={false} />);
    const { getByTestId } = render(<Block name="hero:a:day" loading />);
    expect(getByTestId("placeholder")).toHaveTextContent("none");
  });

  it("remembers nothing without a key", () => {
    render(<Block name={null} height={212} loading={false} />);
    const { getByTestId } = render(<Block name={null} loading />);
    expect(getByTestId("placeholder")).toHaveTextContent("none");
  });

  describe("kept on the phone for an account", () => {
    /** The app closed and opened again: memory is gone, storage is not. */
    const reopen = () => __resetRememberedHeightsForTests();

    it("holds the place on the first visit after the app is opened", () => {
      render(
        <Block name="hero:2" keepFor="alice" height={430} loading={false} />
      );
      reopen();
      const { getByTestId } = render(
        <Block name="hero:2" keepFor="alice" loading />
      );
      expect(getByTestId("placeholder")).toHaveTextContent("430");
    });

    it("is one account's: the next to sign in on the phone starts with none", () => {
      render(
        <Block name="hero:2" keepFor="alice" height={430} loading={false} />
      );
      const { getByTestId } = render(
        <Block name="hero:2" keepFor="bob" loading />
      );
      expect(getByTestId("placeholder")).toHaveTextContent("none");
    });

    it("is not read back at another screen width", () => {
      render(
        <Block name="hero:2" keepFor="alice" height={430} loading={false} />
      );
      reopen();
      window.innerWidth = 320;
      const { getByTestId } = render(
        <Block name="hero:2" keepFor="alice" loading />
      );
      expect(getByTestId("placeholder")).toHaveTextContent("none");
    });

    it("keeps nothing on the phone without an account", () => {
      render(<Block name="hero:2" height={430} loading={false} />);
      expect(localStorage.length).toBe(0);
    });

    it("ignores a record that is not a height", () => {
      localStorage.setItem("tropos.height.hero:2:alice", '{"height":"tall"}');
      const { getByTestId } = render(
        <Block name="hero:2" keepFor="alice" loading />
      );
      expect(getByTestId("placeholder")).toHaveTextContent("none");
    });
  });
});
