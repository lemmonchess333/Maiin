/**
 * Where focus goes as the page changes. It used to go with the link that
 * was pressed, and VoiceOver read on from wherever the last page had been.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Activity,
  lazy,
  StrictMode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  Link,
  MemoryRouter,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import RouteFocus from "@/components/RouteFocus";
import RouteFocusWait from "@/components/RouteFocusWait";
import { markTabBarTap } from "@/lib/tabBarTap";

const pressed = { isActive: false };
beforeEach(() => {
  pressed.isActive = false;
  Object.defineProperty(navigator, "userActivation", {
    configurable: true,
    value: pressed,
  });
});
afterEach(cleanup);

/** What the loading page is waiting for. */
let arrive = () => {};

function Settings() {
  return (
    <>
      <h1>Settings</h1>
      <Link to="/settings/profile">Profile</Link>
      <Link to="/settings/units">Units</Link>
      <button type="button">Sign out</button>
    </>
  );
}

function Section({ title, back }: { title: string; back: string }) {
  const navigate = useNavigate();
  return (
    <>
      {/* A page's own back button goes to its parent as a new visit. */}
      <button type="button" onClick={() => navigate(back)}>
        Back
      </button>
      <h1>{title}</h1>
      <button type="button" onClick={() => navigate(-1)}>
        Swipe back
      </button>
    </>
  );
}

function Late() {
  const [there, setThere] = useState(0);
  useEffect(() => {
    arrive = () => act(() => setThere((n) => n + 1));
  }, []);
  if (there === 0) return <p>Loading</p>;
  return <h1 key={there}>{there === 1 ? "Workout" : "Pull B"}</h1>;
}

/** A list that is read again each time it opens. */
function List() {
  const [read, setRead] = useState(false);
  useEffect(() => {
    arrive = () => act(() => setRead(true));
  }, []);
  return (
    <>
      <h1>History</h1>
      {read && <Link to="/leg-day">Leg day</Link>}
    </>
  );
}

function Search() {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <>
      <h1>Find people</h1>
      <input ref={field} aria-label="Search" />
    </>
  );
}

function Pages() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [rows, setRows] = useState(["Ada", "Ben", "Cy"]);
  const home = pathname === "/";
  return (
    <>
      <main id="main-content">
        {/* A tab is kept, hidden, while another page is open. */}
        <Activity mode={home ? "visible" : "hidden"}>
          <h1>Home</h1>
          {rows.map((r) => (
            <button key={r} type="button" onClick={() => navigate("/late")}>
              {r}
            </button>
          ))}
          <Link to="/settings">Settings</Link>
          <Link to="/find">Find</Link>
          <Link to="/old">Old</Link>
        </Activity>
        {pathname === "/settings" && <Settings />}
        {pathname === "/settings/profile" && (
          <Section title="Profile" back="/settings" />
        )}
        {pathname === "/settings/units" && (
          <Section title="Units" back="/settings" />
        )}
        {pathname === "/late" && <Late />}
        {pathname === "/find" && <Search />}
        {pathname === "/list" && <List />}
        {pathname === "/leg-day" && <Section title="Leg day" back="/list" />}
        {pathname === "/old" && <Navigate to="/settings/units" replace />}
      </main>
      <nav>
        <Link to="/">Home tab</Link>
        <Link to="/settings">Settings tab</Link>
      </nav>
      <button
        type="button"
        onClick={() => {
          setRows((all) => all.filter((r) => r !== "Ben"));
          navigate(-1);
        }}
      >
        Delete and go back
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        System back
      </button>
    </>
  );
}

const open = (at = "/") =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[at]}>
        <Pages />
        <RouteFocus />
      </MemoryRouter>
    </StrictMode>
  );

const link = (name: string) => screen.getByRole("link", { name });
const button = (name: string) => screen.getByRole("button", { name });
const heading = (name: string) => screen.getByRole("heading", { name });

/** As the keyboard and VoiceOver press: focus is on it first. */
async function press(el: HTMLElement) {
  act(() => el.focus());
  fireEvent.click(el);
  // The page is watched for changes, and told of them after each.
  await act(async () => {});
}

/** As a finger does on an iPhone: focus goes nowhere. */
async function tap(el: HTMLElement) {
  pressed.isActive = true;
  fireEvent.click(el);
  await act(async () => {});
}

/** As the app starts: its first screen is up before RouteFocus's code. */
function openEarly(at: string) {
  let come: (code: { default: typeof RouteFocus }) => void = () => {};
  const Soon = lazy(
    () => new Promise<{ default: typeof RouteFocus }>((r) => (come = r))
  );
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[at]}>
        <Pages />
        <Suspense fallback={<RouteFocusWait />}>
          <Soon />
        </Suspense>
      </MemoryRouter>
    </StrictMode>
  );
  return () => act(async () => come({ default: RouteFocus }));
}

describe("a page opened before this code is there", () => {
  it("has focus on its heading once it is, and gives it back to the row", async () => {
    const codeCome = openEarly("/settings");
    await press(link("Profile"));
    expect(document.activeElement).toBe(document.body);
    await codeCome();
    expect(document.activeElement).toBe(heading("Profile"));
    await press(button("Back"));
    expect(document.activeElement).toBe(link("Profile"));
  });

  it("takes focus after a finger's tap too", async () => {
    const codeCome = openEarly("/settings");
    await tap(link("Profile"));
    await codeCome();
    expect(document.activeElement).toBe(heading("Profile"));
  });

  it("is left alone if nobody asked for it: a redirect as the app starts", async () => {
    const codeCome = openEarly("/old");
    expect(heading("Units")).toBeTruthy();
    await codeCome();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus in a field the page opened on", async () => {
    const codeCome = openEarly("/");
    await press(link("Find"));
    await codeCome();
    expect(document.activeElement).toBe(screen.getByLabelText("Search"));
  });

  it("changes nothing when the first page is still there", async () => {
    const codeCome = openEarly("/settings");
    act(() => link("Units").focus());
    await codeCome();
    expect(document.activeElement).toBe(link("Units"));
    await press(link("Units"));
    expect(document.activeElement).toBe(heading("Units"));
  });
});

describe("a page that opens", () => {
  it("gives focus to its heading", async () => {
    open("/settings");
    await press(link("Profile"));
    expect(document.activeElement).toBe(heading("Profile"));
    expect(heading("Profile").tabIndex).toBe(-1);
  });

  it("waits for a heading that comes late, and follows it when the loaded page replaces it", async () => {
    open();
    await press(button("Ada"));
    expect(screen.queryByRole("heading")).toBeNull();
    arrive();
    await act(async () => {});
    expect(document.activeElement).toBe(heading("Workout"));
    arrive();
    await act(async () => {});
    expect(document.activeElement).toBe(heading("Pull B"));
  });

  it("leaves focus alone once a finger or a key has moved on", async () => {
    open();
    await press(button("Ada"));
    fireEvent.pointerDown(document.body);
    arrive();
    await act(async () => {});
    expect(document.activeElement).not.toBe(heading("Workout"));
  });

  it("leaves focus in the field the page opens on", async () => {
    open();
    await press(link("Find"));
    expect(document.activeElement).toBe(screen.getByLabelText("Search"));
  });

  it("is still owed focus when the first page sends it on", async () => {
    open();
    await press(link("Old"));
    expect(document.activeElement).toBe(heading("Units"));
  });

  it("leaves focus on the tab that was pressed", async () => {
    open();
    await press(link("Settings tab"));
    expect(document.activeElement).toBe(link("Settings tab"));
  });

  it("leaves VoiceOver on the phone's own tab bar", async () => {
    open("/settings");
    act(() => heading("Settings").focus());
    act(() => link("Profile").focus());
    markTabBarTap("/");
    // The bar is outside the page: nothing in the page is pressed.
    fireEvent.click(link("Home tab"));
    await act(async () => {});
    expect(document.activeElement).not.toBe(heading("Home"));
  });
});

describe("the first page", () => {
  it("moves no focus as the app opens", async () => {
    open("/settings/profile");
    await act(async () => {});
    expect(document.activeElement).toBe(document.body);
  });

  it("nor on a page it is sent to with nothing pressed", async () => {
    open("/old");
    await act(async () => {});
    expect(heading("Units")).toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("a page gone back to", () => {
  it("is a new page again when it is opened again", async () => {
    open("/settings");
    await press(link("Units"));
    await press(button("Back"));
    await press(link("Units"));
    expect(document.activeElement).toBe(heading("Units"));
  });

  it("gives focus to the row it was left by, drawn anew", async () => {
    open("/settings");
    await press(link("Units"));
    await press(button("Swipe back"));
    expect(document.activeElement).toBe(link("Units"));
  });

  it("does the same by the page's own back button", async () => {
    open("/settings");
    await press(link("Units"));
    await press(button("Back"));
    expect(document.activeElement).toBe(link("Units"));
  });

  it("finds the very row on a tab that was kept", async () => {
    open();
    const row = button("Cy");
    await press(row);
    await press(button("System back"));
    // The button outside the page has focus still, as a tab bar's would.
    expect(document.activeElement).toBe(button("System back"));

    await press(button("Cy"));
    arrive();
    await act(async () => {});
    fireEvent.click(button("System back"));
    await act(async () => {});
    expect(document.activeElement).toBe(row);
  });

  it("goes to the row beside, once that row has gone", async () => {
    open();
    await press(button("Ben"));
    arrive();
    await act(async () => {});
    fireEvent.click(button("Delete and go back"));
    await act(async () => {});
    expect(document.activeElement).toBe(button("Cy"));
  });

  it("moves on to the row when it comes in just after the heading", async () => {
    open("/list");
    arrive();
    await press(link("Leg day"));
    await press(button("Back"));
    expect(document.activeElement).toBe(heading("History"));
    arrive();
    await act(async () => {});
    expect(document.activeElement).toBe(link("Leg day"));
  });

  it("gives a finger's tap the heading, and no control a ring", async () => {
    open("/settings");
    await tap(link("Units"));
    expect(document.activeElement).toBe(heading("Units"));
    await tap(button("Back"));
    expect(document.activeElement).toBe(heading("Settings"));
  });
});
