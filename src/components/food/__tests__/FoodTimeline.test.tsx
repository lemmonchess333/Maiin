/**
 * The diary's list (Pol1): a deleted meal folds away rather than
 * vanishing, and a day with photos lines every name up behind a
 * thumbnail or its slot's tile.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Meal } from "@/hooks/useMeals";

const motionPref = vi.hoisted(() => ({ reduce: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => motionPref.reduce,
}));
const photos = vi.hoisted(() => ({ urls: {} as Record<string, string> }));
vi.mock("@/hooks/useFoodPhotoUrls", () => ({
  useFoodPhotoUrls: (ids: readonly string[]) =>
    Object.fromEntries(
      ids.filter((id) => photos.urls[id]).map((id) => [id, photos.urls[id]])
    ),
}));
vi.mock("@/lib/foodAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import FoodTimeline from "../FoodTimeline";

function meal(id: string, foodName: string, extra: Partial<Meal> = {}): Meal {
  return {
    id,
    date: "2026-10-11",
    foodName,
    items: [],
    totalCalories: 400,
    totalProtein: 20,
    totalCarbs: 40,
    totalFat: 10,
    confidence: "high",
    createdAt: new Date(2026, 9, 11, 12, 30),
    meal: "lunch",
    ...extra,
  } as Meal;
}

/** A meal an older build scanned, with the photo's server URL still on it,
 *  as the document holds it until the purge reaches it. */
function legacyMeal(id: string, foodName: string, extra: Partial<Meal> = {}) {
  return {
    ...meal(id, foodName, extra),
    photoUrl: `https://example.test/${id}.jpg`,
    photoPath: `food-photos/me/${id}.jpg`,
  } as Meal;
}

function diary(meals: Meal[], onScanBarcode?: (from: DOMRect) => void) {
  return (
    <FoodTimeline
      meals={meals}
      openRowId={null}
      setOpenRowId={() => {}}
      onDelete={() => {}}
      onEdit={() => {}}
      onScanBarcode={onScanBarcode}
    />
  );
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* A row is named by what it shows, the food's name first (WCAG 2.5.3,
   Label in Name), then ", edit"; its Delete is named "Delete …". */
const rowFor = (name: string) =>
  screen.queryByRole("button", {
    name: new RegExp(`^${escapeRegExp(name)}\\b`),
  });

beforeEach(() => {
  motionPref.reduce = false;
  photos.urls = {};
});

afterEach(() => document.documentElement.classList.remove("dark"));

describe("FoodTimeline — an empty day", () => {
  it("says the diary is empty and what goes in it, without pointing at the composer", () => {
    /* The composer sits directly above this card, so "Log a meal above"
       pointed at something already in view. */
    render(diary([]));
    // DS4: a row with the plate, not the hexagon "nothing yet" block.
    expect(screen.queryByText("Nothing logged yet")).toBeNull();
    expect(
      screen.getByText("Meals you log today show here.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/above/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers the barcode scan, and hands over where it was tapped", () => {
    const scan = vi.fn();
    render(diary([], scan));
    fireEvent.click(screen.getByRole("button", { name: "Scan a barcode" }));
    expect(scan).toHaveBeenCalledOnce();
    expect(scan.mock.calls[0][0]).toHaveProperty("width");
  });

  it("stops offering it once something is logged", () => {
    render(diary([meal("m1", "Porridge")], vi.fn()));
    expect(screen.queryByRole("button", { name: "Scan a barcode" })).toBeNull();
  });
});

describe("FoodTimeline — a deleted meal folds away (Pol1)", () => {
  it("keeps the row while it folds, then lets it go", async () => {
    // Its exit sat in a presence of its own that unmounted with it, so
    // the row vanished in one frame and the rows below jumped up.
    const soup = meal("m1", "Soup");
    const salad = meal("m2", "Salad", {
      createdAt: new Date(2026, 9, 11, 13, 0),
    });
    const view = render(diary([soup, salad]));
    view.rerender(diary([salad]));
    expect(rowFor("Soup")).not.toBeNull();
    await waitFor(() => expect(rowFor("Soup")).toBeNull());
    expect(rowFor("Salad")).not.toBeNull();
  });

  it("lets it go at once under Reduce Motion", () => {
    motionPref.reduce = true;
    const soup = meal("m1", "Soup");
    const salad = meal("m2", "Salad", {
      createdAt: new Date(2026, 9, 11, 13, 0),
    });
    const view = render(diary([soup, salad]));
    view.rerender(diary([salad]));
    expect(rowFor("Salad")).not.toBeNull();
    expect(rowFor("Soup")).toBeNull();
  });
});

describe("FoodTimeline — thumbnails (Pol1)", () => {
  it.each(["light", "dark"])(
    "shows a later grouped portion's local photo in %s mode",
    (theme) => {
      document.documentElement.classList.toggle("dark", theme === "dark");
      photos.urls = { scanned: "data:image/jpeg;base64,c2Nhbm5lZA==" };
      const { container } = render(
        diary([
          meal("typed", "Soup"),
          meal("scanned", "Soup"),
          meal("other", "Oats", { meal: "breakfast" }),
        ])
      );
      expect(container.querySelectorAll("img[data-food-photo]")).toHaveLength(
        1
      );
      expect(container.querySelector("img[data-food-photo]")).toHaveAttribute(
        "src",
        photos.urls.scanned
      );
      expect(rowFor("Soup")).not.toBeNull();
      expect(container.querySelector('[data-food-art="bowl"]')).not.toBeNull();
    }
  );

  it("uses the first local photo across the group, never a server URL an older build left", () => {
    photos.urls = {
      scanned: "data:image/jpeg;base64,c2Nhbm5lZA==",
      later: "data:image/jpeg;base64,bGF0ZXI=",
    };
    const { container } = render(
      diary([
        legacyMeal("legacy", "Soup"),
        meal("scanned", "Soup"),
        meal("later", "Soup"),
      ])
    );
    expect(container.querySelectorAll("img[data-food-photo]")).toHaveLength(1);
    expect(container.querySelector("img[data-food-photo]")).toHaveAttribute(
      "src",
      photos.urls.scanned
    );
  });

  it("gives every row a picture, its photo or our drawing", () => {
    photos.urls = { m1: "data:image/jpeg;base64,c2FsbW9u" };
    const { container } = render(
      diary([
        meal("m1", "Salmon", {
          meal: "dinner",
          createdAt: new Date(2026, 9, 11, 19, 30),
        }),
        meal("m2", "Oats", {
          meal: "breakfast",
          createdAt: new Date(2026, 9, 11, 8, 10),
        }),
      ])
    );
    expect(container.querySelectorAll("img[data-food-photo]")).toHaveLength(1);
    expect(container.querySelector('[data-food-art="bowl"]')).not.toBeNull();
  });

  /* Owner, 2026-11-21: every photo older builds stored on the server is
     deleted, so the app shows none. A meal that still carried the URL must
     not draw it, or draw a broken picture where the file is gone. */
  it("shows no photo for a meal that carries only a server photoUrl", () => {
    const { container } = render(
      diary([
        legacyMeal("m1", "Salmon", { meal: "dinner" }),
        meal("m2", "Oats", { meal: "breakfast" }),
      ])
    );
    // Anchor: the meal is on the diary, so the missing photo is the rule's.
    expect(rowFor("Salmon")).not.toBeNull();
    expect(container.querySelectorAll("img[data-food-photo]")).toHaveLength(0);
    expect(container.innerHTML).not.toContain("example.test");
    expect(container.querySelector('[data-food-art="bowl"]')).not.toBeNull();
  });

  it("draws a day without photos too", () => {
    const { container } = render(
      diary([meal("m1", "Oats", { meal: "breakfast" })])
    );
    expect(rowFor("Oats")).not.toBeNull();
    expect(container.querySelector('[data-food-art="bowl"]')).not.toBeNull();
  });
});

describe("FoodTimeline — portion identity", () => {
  const portion = {
    name: "Oats",
    portionSize: "1 bowl",
    calories: 400,
    protein: 20,
    carbs: 40,
    fat: 10,
  };

  it.each([
    { totalCalories: 100 },
    { totalProtein: 30 },
    { items: [{ ...portion, name: "Oats and berries" }] },
    { items: [{ ...portion, portionSize: "2 cups" }] },
  ])(
    "keeps incompatible same-name portions separately editable: %j",
    (change) => {
      const first = meal("small", "Oats", { items: [portion] });
      const second = meal("large", "Oats", { items: [portion], ...change });
      const onEdit = vi.fn();
      render(
        <FoodTimeline
          meals={[first, second]}
          openRowId={null}
          setOpenRowId={() => {}}
          onDelete={() => {}}
          onEdit={onEdit}
        />
      );
      const rows = screen.getAllByRole("button", { name: /^Oats\b/ });
      expect(rows).toHaveLength(2);
      rows.forEach((row) => fireEvent.click(row));
      expect(
        onEdit.mock.calls.map(([group]) => group.meals.map((m: Meal) => m.id))
      ).toEqual([["small"], ["large"]]);
    }
  );

  it.each([false, true])(
    "names each incompatible portion for editing and deletion (Reduce Motion: %s)",
    (reduce) => {
      motionPref.reduce = reduce;
      const onEdit = vi.fn();
      const onDelete = vi.fn();
      const records = [
        meal("small", "Oats", { totalCalories: 100, items: [portion] }),
        meal("plain", "Oats", { items: [portion] }),
        meal("protein", "Oats", { totalProtein: 30, items: [portion] }),
        meal("berries", "Oats", {
          items: [{ ...portion, name: "Oats and berries" }],
        }),
        meal("cups", "Oats", {
          items: [{ ...portion, portionSize: "2 cups" }],
        }),
      ];
      render(
        <FoodTimeline
          meals={records}
          openRowId={null}
          setOpenRowId={() => {}}
          onDelete={onDelete}
          onEdit={onEdit}
        />
      );
      const labels = [
        "Oats, Lunch, 100 kcal, 1 serving, 20 g protein, 40 g carbs, 10 g fat, Oats (1 bowl)",
        "Oats, Lunch, 400 kcal, 1 serving, 20 g protein, 40 g carbs, 10 g fat, Oats (1 bowl)",
        "Oats, Lunch, 400 kcal, 1 serving, 30 g protein, 40 g carbs, 10 g fat, Oats (1 bowl)",
        "Oats, Lunch, 400 kcal, 1 serving, 20 g protein, 40 g carbs, 10 g fat, Oats and berries (1 bowl)",
        "Oats, Lunch, 400 kcal, 1 serving, 20 g protein, 40 g carbs, 10 g fat, Oats (2 cups)",
      ];
      labels.forEach((label) => {
        // The row's own words, then the details that tell it apart.
        const edit = screen.getByRole("button", {
          name: new RegExp(`^Oats\\b.*, ${escapeRegExp(label)}, edit$`),
        });
        fireEvent.click(edit);
      });
      expect(onEdit.mock.calls.map(([group]) => group.meals[0].id)).toEqual(
        records.map((record) => record.id)
      );
      fireEvent.click(
        screen.getByRole("button", { name: `Delete ${labels[3]}` })
      );
      expect(onDelete).toHaveBeenCalledWith(["berries"], "Oats");
    }
  );

  it("keeps identical repeats together despite timestamps and revision metadata", () => {
    const first = meal("first", "Oats", { items: [portion] });
    const second = meal("second", "Oats", {
      items: [{ ...portion }],
      createdAt: new Date(2026, 9, 11, 13, 30),
      revisionCount: 4,
      userEditCount: 2,
    });
    const onEdit = vi.fn();
    render(
      <FoodTimeline
        meals={[first, second]}
        openRowId={null}
        setOpenRowId={() => {}}
        onDelete={() => {}}
        onEdit={onEdit}
      />
    );
    fireEvent.click(rowFor("Oats")!);
    expect(onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ meals: [first, second] })
    );
  });
});

describe("FoodTimeline — the portion on each row", () => {
  // The dot is tied to the fact before it (`joinFacts`), by a no-break space.
  const caption = (name: string) =>
    rowFor(name)
      ?.querySelector("[data-row-when]")
      ?.textContent?.replace(/\u00a0/g, " ") ?? null;
  const one = (portionSize: string) => [
    {
      name: "Food",
      portionSize,
      calories: 400,
      protein: 20,
      carbs: 40,
      fat: 10,
    },
  ];
  /* A logged time, as Firestore hands one back. */
  const at = (hour: number, minute: number) => ({
    toDate: () => new Date(2026, 9, 11, hour, minute),
  });

  it("leads the caption with a scaled serving, then the slot and time", () => {
    // A wrong serving can be spotted only if the row says what it was.
    render(
      diary([
        meal("m1", "Granola", {
          items: one("1.5x 1 serving"),
          createdAt: at(12, 30),
        }),
      ])
    );
    expect(caption("Granola")).toBe("1.5 servings · Lunch · 12:30");
  });

  /* Owner's recording, 29 November 2026: "Eggs whites (x3) · 2 servings"
     over "1 serving · Lunch · 11:43", two counts that disagree. A row of
     several meals says their total once, in its pill. */
  it("says a grouped row's servings once, in its pill", () => {
    render(
      diary([
        meal("m1", "Egg whites", {
          items: one("1 serving"),
          createdAt: at(11, 43),
        }),
        meal("m2", "Egg whites", {
          items: one("1 serving"),
          createdAt: at(11, 43),
        }),
      ])
    );
    expect(rowFor("Egg whites")?.textContent).toContain("2 servings");
    expect(caption("Egg whites")).toBe("Lunch · 11:43");
  });

  /* A second serving added late from the row's + joined the breakfast
     row as "Breakfast · 23:00" and moved it to the top of the day. */
  it("keeps a grouped row at its first serving's time and place", () => {
    render(
      diary([
        meal("m1", "Oats", {
          items: one("1 serving"),
          meal: "breakfast",
          createdAt: at(8, 0),
        }),
        meal("m3", "Soup", { items: one("1 bowl"), createdAt: at(13, 0) }),
        meal("m2", "Oats", {
          items: one("1 serving"),
          meal: "breakfast",
          createdAt: at(23, 0),
        }),
      ])
    );
    expect(caption("Oats")).toBe("Breakfast · 08:00");
    // Newest first: the 13:00 soup stays above the breakfast row.
    expect(
      rowFor("Soup")!.compareDocumentPosition(rowFor("Oats")!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("says grams unspaced, as the food surface does", () => {
    render(
      diary([
        meal("m1", "Rice", {
          items: one("1.5x 100g"),
          createdAt: at(12, 30),
        }),
      ])
    );
    expect(caption("Rice")).toBe("150g · Lunch · 12:30");
  });

  it("keeps the slot and time alone for an entry with no portion", () => {
    render(
      diary([
        meal("m1", "Soup", { items: one(""), createdAt: at(12, 30) }),
        meal("m2", "Stew", {
          items: [...one("200g"), ...one("1 cup")],
          createdAt: at(13, 0),
        }),
      ])
    );
    expect(caption("Soup")).toBe("Lunch · 12:30");
    expect(caption("Stew")).toBe("Lunch · 13:00");
  });
});

describe("FoodTimeline — interleaved training sessions", () => {
  it("interleaves completed lifts and runs chronologically with meals and supports tap navigation", () => {
    const onOpenSession = vi.fn();
    const { container } = render(
      <FoodTimeline
        meals={[
          meal("m1", "Oats", {
            meal: "breakfast",
            createdAt: new Date(2026, 9, 11, 7, 30),
          }),
          meal("m2", "Protein shake", {
            meal: "snacks",
            totalProtein: 32,
            createdAt: new Date(2026, 9, 11, 10, 15),
          }),
        ]}
        sessions={[
          {
            id: "w1",
            kind: "lift",
            date: "2026-10-11",
            title: "Lift · Bench Press",
            loggedAtMs: new Date(2026, 9, 11, 9, 0).getTime(),
            calories: 320,
            durationMinutes: 45,
          },
          {
            id: "r1",
            kind: "run",
            date: "2026-10-11",
            title: "Tempo run",
            loggedAtMs: new Date(2026, 9, 11, 18, 0).getTime(),
            calories: 520,
            durationMinutes: 40,
            distanceM: 8000,
          },
        ]}
        onOpenSession={onOpenSession}
        openRowId={null}
        setOpenRowId={() => {}}
        onDelete={() => {}}
        onEdit={() => {}}
      />
    );

    // Its own heading and the day's calories; what it holds is read out.
    expect(
      screen.getByRole("heading", {
        name: "Today’s log, 2 items, 1 lift, 1 run",
      })
    ).toBeInTheDocument();
    expect(screen.getByRole("region")).toHaveTextContent(/800 kcal/);
    expect(
      container.querySelector('[data-training-timeline-row="lift"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-training-timeline-row="run"]')
    ).not.toBeNull();
    // Each in its sport's colour, and a step quieter than the food.
    expect(
      container.querySelector('[data-training-timeline-row="lift"] svg')
        ?.parentElement
    ).toHaveClass("bg-lifting/13", "text-lifting-strong");
    expect(
      container.querySelector('[data-training-timeline-row="run"] svg')
        ?.parentElement
    ).toHaveClass("bg-running/13", "text-running-strong");
    expect(screen.getByText("Refuelled after")).toBeInTheDocument();
    expect(
      screen.getByText("Post-run · top up carbs & fluids")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Tempo run, view session" })
    );
    expect(onOpenSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r1", kind: "run" })
    );
  });

  it("shows completed training sessions even before the first meal of the day is logged", () => {
    render(
      <FoodTimeline
        meals={[]}
        sessions={[
          {
            id: "w1",
            kind: "lift",
            date: "2026-10-11",
            title: "Lift · Squat",
            loggedAtMs: new Date(2026, 9, 11, 8, 0).getTime(),
            calories: 280,
          },
        ]}
        openRowId={null}
        setOpenRowId={() => {}}
        onDelete={() => {}}
        onEdit={() => {}}
      />
    );
    expect(screen.getByText("Lift · Squat")).toBeInTheDocument();
    expect(screen.getByText("Post-lift · aim for protein")).toBeInTheDocument();
    expect(
      screen.getByText("Meals you log today show here.")
    ).toBeInTheDocument();
  });
});
