import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { createRef } from "react";
import ShareCardRenderer, {
  type ShareCardRenderData,
  type ShareTemplate,
  type ShareFormat,
  type ShareBackground,
} from "../ShareCardRenderer";
import { groupText, groupTextRe } from "@/test/localeGrouping";
import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";

afterEach(() => cleanup());

const base: ShareCardRenderData = {
  unit: "km" as const,
  template: "run",
  format: "story",
  background: "brand",
  handle: "Alex",
  date: "12 Jun 2026",
  distanceKm: 10.42,
  durationSec: 3245,
  paceSecPerKm: 312,
  elevationM: 84,
  routePath: "M100,100L500,300L800,900",
  totalVolumeKg: 12400,
  exerciseCount: 6,
  prCount: 2,
  prExercise: "Back Squat",
  splits: [
    { lap: 1, paceSecPerKm: 305 },
    { lap: 2, paceSecPerKm: 318 },
  ],
};

describe("ShareCardRenderer — the sharer's unit", () => {
  /* A share card is an IMAGE, so the unit is fixed at export and cannot
     depend on who opens it. That makes the sharer's preference the only
     answer available — and it is the one that matches what the numbers
     mean to the person posting them. */
  function renderUnit(unit: "km" | "mi") {
    const { container } = render(
      <ShareCardRenderer data={{ ...base, unit, template: "run" }} />
    );
    return container.textContent ?? "";
  }

  it("renders a run card in metric", () => {
    const text = renderUnit("km");
    expect(text).toContain("10.42"); // 10.42 km, two decimals
    expect(text).toContain("5:12"); // 312 s/km
    expect(text).toContain("84m"); // climb
  });

  it("renders the same run in miles — every stat, not just the distance", () => {
    /* The failure this guards is a PARTIAL conversion: one stat converted
       and the four beside it left metric is worse than a fully metric
       card, because nothing on the image says which is which. */
    const text = renderUnit("mi");
    expect(text).toContain("6.47"); // 10.42 km → 6.47 mi
    expect(text).toContain("8:22"); // 312 s/km → 8:22 /mi
    expect(text).toContain("276ft"); // 84 m → 276 ft
    expect(text).not.toMatch(/\bkm\b/);
  });

  it("splits are laps in the sharer's unit, paced in it too", () => {
    expect(renderUnit("km")).toContain("5:05");
    expect(renderUnit("mi")).toContain("8:11"); // 305 s/km → 8:11 /mi
  });
});

describe("ShareCardRenderer", () => {
  const templates: ShareTemplate[] = ["run", "lift", "hybrid"];
  const formats: ShareFormat[] = ["story", "square"];
  const backgrounds: ShareBackground[] = [
    "brand",
    "brand",
    "transparent",
    "photo",
  ];

  it("renders every template × format × background without throwing", () => {
    for (const template of templates) {
      for (const format of formats) {
        for (const background of backgrounds) {
          const { unmount } = render(
            <ShareCardRenderer
              data={{
                ...base,
                template,
                format,
                background,
                photoUrl: "x.jpg",
              }}
              offscreen={false}
            />
          );
          unmount();
        }
      }
    }
    expect(true).toBe(true);
  });

  /* DESIGN_GUIDE §14p: the lockup at the foot, the mark beside "Tropos"
     in the figure face, about a quarter of the card's width (the median
     of the reference apps that sign their cards), with the sharer's name
     and the date across the same row. */
  it("signs the card with the lockup at its foot, the name and date across from it", () => {
    render(<ShareCardRenderer data={base} offscreen={false} />);
    const lockup = document.querySelector("[data-share-lockup]") as HTMLElement;
    const mark = lockup.querySelector("[data-share-mark]")!;
    expect(
      [...mark.querySelectorAll("path")].map((p) => p.getAttribute("d"))
    ).toEqual([MARK_BAR, MARK_STEM]);
    expect(mark.getAttribute("height")).toBe("64");
    expect(mark.querySelector("path")?.getAttribute("fill")).toBe("#7B72E9");
    const word = screen.getByText("Tropos");
    expect(lockup).toContainElement(word);
    expect(word.style.fontFamily).toMatch(/^["']Archivo Variable["']/);
    expect(word.style.fontWeight).toBe("800");
    expect(word.style.fontSize).toBe("56px");
    expect(lockup.style.flexShrink).toBe("0");
    // One row: the lockup, then the name over the date at its right.
    const row = lockup.parentElement!;
    expect(row.style.display).toBe("flex");
    expect(row.lastElementChild).toHaveTextContent("Alex12 Jun 2026");
    expect((row.lastElementChild as HTMLElement).style.textAlign).toBe("right");
    // Never a banner across the top.
    expect(screen.queryByText("TROPOS")).toBeNull();
  });

  /* A brand's mark is one colour everywhere, and the template's colour is
     for the person's data (§0 rule 1): a food card's figure is orange, its
     lockup is not. */
  it("draws the same lockup on every card: the mark purple, the name white", () => {
    for (const data of [
      { template: "nutrition" as const, calories: 2284 },
      { template: "run" as const, tone: "achievement" as const },
      { template: "lift" as const, tone: "running" as const },
    ]) {
      const { unmount } = render(
        <ShareCardRenderer
          data={{ ...base, background: "brand", ...data }}
          offscreen={false}
        />
      );
      const fills = [
        ...document.querySelectorAll("[data-share-mark] path"),
      ].map((p) => p.getAttribute("fill"));
      expect(fills).toEqual(["#7B72E9", "#7B72E9"]);
      expect(screen.getByText("Tropos").style.color).toMatch(
        /^(#ffffff|rgb\(255, 255, 255\))$/
      );
      unmount();
    }
  });

  it("keeps the lockup's size on a square card, with the card's scale", () => {
    render(
      <ShareCardRenderer
        data={{ ...base, format: "square" }}
        offscreen={false}
      />
    );
    expect(screen.getByText("Tropos").style.fontSize).toBe(`${56 * 0.82}px`);
    expect(
      document.querySelector("[data-share-mark]")?.getAttribute("height")
    ).toBe(String(64 * 0.82));
  });

  it("ends a long name in an ellipsis rather than moving the lockup", () => {
    render(
      <ShareCardRenderer
        data={{
          ...base,
          handle: "Alexandra Montgomery-Fitzwilliam Hargreaves",
        }}
        offscreen={false}
      />
    );
    const name = document.querySelector("[data-share-handle]") as HTMLElement;
    expect(name.style.textOverflow).toBe("ellipsis");
    expect(name.style.whiteSpace).toBe("nowrap");
    expect(name.style.overflow).toBe("hidden");
    expect((name.parentElement as HTMLElement).style.minWidth).toBe("0px");
  });

  /* §10: a clear card is laid over a picture the app never sees, so the
     lockup and the name carry their own dark keyline; a photo card's foot
     is darker than the rest of its scrim. The keyline is a text shadow and
     a stroke under the mark, which every engine rasterises. */
  it("keeps the foot readable on a clear card and on a photo", () => {
    const foot = (background: ShareBackground) => {
      const { container, unmount } = render(
        <ShareCardRenderer
          data={{ ...base, background, photoUrl: "x.jpg" }}
          offscreen={false}
        />
      );
      const word = screen.getByText("Tropos");
      const look = {
        shadow: word.style.textShadow,
        nameShadow: (
          document.querySelector("[data-share-handle]")!
            .parentElement as HTMLElement
        ).style.textShadow,
        markPaths: document.querySelectorAll("[data-share-mark] path").length,
        footBand: [...container.querySelectorAll("div")].some((d) =>
          /rgba\(0, ?0, ?0, ?0\.6\) 70%/.test(d.style.background)
        ),
      };
      unmount();
      return look;
    };
    const clear = foot("transparent");
    expect(clear.shadow).toMatch(/rgba\(0, ?0, ?0, ?0\.85\)/);
    expect(clear.nameShadow).toMatch(/rgba\(0, ?0, ?0, ?0\.85\)/);
    expect(clear.markPaths).toBe(4);
    const brand = foot("brand");
    expect(brand.shadow).toBe("");
    expect(brand.markPaths).toBe(2);
    expect(brand.footBand).toBe(false);
    expect(foot("photo").footBand).toBe(true);
  });

  /* The owner: the number was too big on the card. Its hero figure is
     about 40% of the card's width at five characters, a little less at
     six, on every card whose figure ran past half of it. */
  it("sets a wide hero figure at 150 px, and a longer one at 128", () => {
    const heroSize = (
      data: Partial<ShareCardRenderData>,
      text: string | RegExp
    ) => {
      const { unmount } = render(
        <ShareCardRenderer data={{ ...base, ...data }} offscreen={false} />
      );
      const size = (screen.getByText(text) as HTMLElement).style.fontSize;
      unmount();
      return size;
    };
    expect(
      heroSize({ template: "lift", totalVolumeKg: 2295 }, /^2\D295$/)
    ).toBe("150px");
    expect(
      heroSize({ template: "lift", totalVolumeKg: 12400 }, /^12\D400$/)
    ).toBe("128px");
    expect(heroSize({ template: "run", distanceKm: 10.42 }, "10.42")).toBe(
      "150px"
    );
    expect(
      heroSize({ template: "nutrition", calories: 2284 }, /^2\D284$/)
    ).toBe("150px");
    expect(
      heroSize(
        { template: "lift", totalVolumeKg: 2295, format: "square" },
        /^2\D295$/
      )
    ).toBe(`${150 * 0.82}px`);
  });

  /* DS4 (§0 rules 1 and 2, §14m rules 12-14 and 31): the card wears the
     session's meaning colour on the app's dark stage, as the finish screen
     does. A run's route is running's coral and a new best's is gold;
     never the lifting purple on a run, and never a field of colour. */
  it("draws a run in running's coral and a new best in gold, on the dark stage", () => {
    const card = (data: Partial<ShareCardRenderData>) => {
      const { container, unmount } = render(
        <ShareCardRenderer
          data={{ ...base, background: "brand", ...data }}
          offscreen={false}
        />
      );
      const root = container.firstElementChild as HTMLElement;
      const look = {
        stage: root.style.backgroundColor,
        light: root.style.backgroundImage,
        route: document
          .querySelector("svg:not([data-share-mark]) path[d]")
          ?.getAttribute("stroke"),
      };
      unmount();
      return look;
    };
    const run = card({ template: "run" });
    expect(run.route?.toLowerCase()).toBe("#d4637a");
    expect(run.stage).not.toBe("");
    // The stage is flat: no light behind the route or the drawing
    // (DESIGN_GUIDE §14o), whatever the session or its tone.
    expect(run.light).toBe("");
    const best = card({ template: "run", tone: "achievement" });
    expect(best.route?.toLowerCase()).toBe("#ffd700");
    expect(best.light).toBe("");
    const lift = card({ template: "lift" });
    expect(lift.stage).toBe(run.stage);
    expect(lift.light).toBe("");
  });

  it("LIFT heads the card with the session done, its drawing and the reward's sentence", () => {
    render(
      <ShareCardRenderer
        data={{
          ...base,
          template: "lift",
          headline: "Pull A done",
          line: "You rowed 35 kg × 8, a new best by 2.5 kg.",
          tone: "achievement",
          artSrc: "/form-art/barbell-row.webp",
        }}
        offscreen={false}
      />
    );
    expect(screen.getByText("Pull A done")).toBeTruthy();
    expect(
      screen.getByText("You rowed 35 kg × 8, a new best by 2.5 kg.")
    ).toBeTruthy();
    expect(document.querySelector("img")?.getAttribute("src")).toBe(
      "/form-art/barbell-row.webp"
    );
    // The sentence says the best, so the PR pill does not say it twice.
    expect(screen.queryByText(/2 PRs/)).toBeNull();
  });

  it("RUN draws the abstract route polyline from the supplied path", () => {
    render(<ShareCardRenderer data={base} offscreen={false} />);
    const path = document.querySelector("svg:not([data-share-mark]) path");
    expect(path?.getAttribute("d")).toBe("M100,100L500,300L800,900");
  });

  it("RUN with no routePath omits the route svg (manual / GPS-less run)", () => {
    render(
      <ShareCardRenderer
        data={{ ...base, routePath: undefined }}
        offscreen={false}
      />
    );
    // The brand mark is the card's only drawing.
    expect(
      document.querySelector("svg:not([data-share-mark]) path")
    ).toBeNull();
    // Stats still render — the card stands on the numbers.
    expect(screen.getByText("kilometres")).toBeTruthy();
  });

  it("hidden stats are omitted from the card", () => {
    render(
      <ShareCardRenderer
        data={{ ...base, hiddenStats: new Set(["distance", "pace"]) }}
        offscreen={false}
      />
    );
    expect(screen.queryByText("kilometres")).toBeNull();
    expect(screen.queryByText("/km pace")).toBeNull();
    // Un-hidden stat still shows.
    expect(screen.getByText("time")).toBeTruthy();
  });

  it("LIFT shows a PR callout when PRs were set, hides it otherwise", () => {
    const { unmount } = render(
      <ShareCardRenderer
        data={{ ...base, template: "lift" }}
        offscreen={false}
      />
    );
    expect(screen.getByText(/Back Squat/)).toBeTruthy();
    expect(screen.getByText(/^kg lifted/)).toBeTruthy();
    unmount();

    render(
      <ShareCardRenderer
        data={{ ...base, template: "lift", prCount: 0 }}
        offscreen={false}
      />
    );
    expect(screen.queryByText(/Back Squat/)).toBeNull();
  });

  it("LIFT gives a bodyweight session its reps, not 0 kg lifted", () => {
    const { container } = render(
      <ShareCardRenderer
        data={{
          ...base,
          template: "lift",
          totalVolumeKg: 0,
          totalReps: 60,
        }}
        offscreen={false}
      />
    );
    expect(screen.getByText(/^reps/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/kg lifted/);
  });

  /* SO-S2: the lifts themselves, not a count of them. */
  it("LIFT lists its lifts, a new best first in gold", () => {
    const lifts = [
      { name: "Barbell Row", weightKg: 35, reps: 8, best: true },
      { name: "Pull-Up", weightKg: 0, reps: 9 },
      { name: "Plank", weightKg: 0, reps: 45, timed: true },
    ];
    const { container, rerender } = render(
      <ShareCardRenderer
        data={{ ...base, template: "lift", exerciseCount: 3, lifts }}
        offscreen={false}
      />
    );
    const rows = () =>
      [...(container.querySelector("[data-share-lifts]")?.children ?? [])].map(
        (row) => row.textContent
      );
    expect(rows()).toEqual([
      "Barbell RowNew best · 35 kg × 8",
      "Pull-Up9 reps",
      "Plank45 s",
    ]);
    expect(container.textContent).not.toContain("3 exercises");
    // Hiding the bests keeps the lift and drops the claim; hiding the
    // exercises takes the rows away.
    rerender(
      <ShareCardRenderer
        data={{
          ...base,
          template: "lift",
          lifts,
          hiddenStats: new Set(["prs"]),
        }}
        offscreen={false}
      />
    );
    expect(rows()[0]).toBe("Barbell Row35 kg × 8");
    rerender(
      <ShareCardRenderer
        data={{
          ...base,
          template: "lift",
          lifts,
          hiddenStats: new Set(["exercises"]),
        }}
        offscreen={false}
      />
    );
    expect(rows()).toEqual([]);
  });

  /* Lift18: the volume in the SHARER's lifting unit, as the distance is
     in theirs. 12,400 kg is 27,337 lb. */
  it("LIFT reads the volume in the sharer's lifting unit", () => {
    const { container, unmount } = render(
      <ShareCardRenderer
        data={{ ...base, template: "lift" }}
        offscreen={false}
      />
    );
    // The hero figure in full, grouped, as the finish screen writes it.
    expect(container.textContent).toMatch(/12\D400kg lifted/);
    unmount();
    const lb = render(
      <ShareCardRenderer
        data={{ ...base, template: "lift", liftUnit: "lbs" }}
        offscreen={false}
      />
    );
    expect(lb.container.textContent).toMatch(/27\D337lb lifted/);
    expect(lb.container.textContent).not.toMatch(/12\D400/);
    lb.unmount();
    const small = render(
      <ShareCardRenderer
        data={{
          ...base,
          template: "lift",
          liftUnit: "lbs",
          totalVolumeKg: 400,
        }}
        offscreen={false}
      />
    );
    expect(small.container.textContent).toContain("882lb lifted");
  });

  it("HYBRID surfaces the combined lift + run rhythm (the differentiator)", () => {
    render(
      <ShareCardRenderer
        data={{ ...base, template: "hybrid" }}
        offscreen={false}
      />
    );
    expect(screen.getByText("Lift + Run")).toBeTruthy();
    expect(screen.getByText("lifted")).toBeTruthy();
    expect(screen.getByText("ran")).toBeTruthy();
    expect(screen.getByText("total time")).toBeTruthy();
  });

  it("NUTRITION renders the calories hero + macro line (S2 macro-day card)", () => {
    render(
      <ShareCardRenderer
        data={{
          ...base,
          template: "nutrition",
          calories: 2284,
          calorieTarget: 2300,
          protein: 162,
          carbs: 248,
          fat: 61,
        }}
        offscreen={false}
      />
    );
    expect(screen.getByText(groupText(2284))).toBeTruthy();
    expect(
      screen.getByText(new RegExp(`of ${groupTextRe(2300)} kcal`))
    ).toBeTruthy();
    expect(screen.getByText(/162P/)).toBeTruthy();
    expect(screen.getByText(/248C/)).toBeTruthy();
  });

  it("forwards a ref to the root node (for html-to-image rasterisation)", () => {
    const ref = createRef<HTMLDivElement>();
    render(<ShareCardRenderer data={base} ref={ref} />);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
  });
});

describe("ShareCardRenderer — an anniversary (App1 Q58)", () => {
  it("draws its name, the figure and the sentence, with the mark and handle", () => {
    const { container } = render(
      <ShareCardRenderer
        data={{
          unit: "km",
          template: "anniversary",
          format: "square",
          background: "brand",
          handle: "Alex",
          date: "14 Nov 2026",
          headline: "50th session",
          figure: "50",
          figureUnit: "sessions",
          line: "50 sessions on Tropos. 100 is next.",
          tone: "lifting",
        }}
      />
    );
    const text = container.textContent ?? "";
    for (const words of [
      "50th session",
      "50",
      "sessions",
      "50 sessions on Tropos. 100 is next.",
      "Alex",
      "14 Nov 2026",
    ])
      expect(text).toContain(words);
    expect(container.querySelector("[data-share-mark]")).not.toBeNull();
  });
});

describe("ShareCardRenderer — the weekly print (§14bf)", () => {
  const WEEK = [
    { day: 0, sport: "lift" as const, minutes: 52 },
    { day: 4, sport: "lift" as const, minutes: 49 },
    { day: 4, sport: "run" as const, minutes: 33 },
  ];
  const print: ShareCardRenderData = {
    ...base,
    template: "recap",
    recapTitle: "My week",
    sessionsCount: 3,
    distanceKm: 5.2,
    totalVolumeKg: 9400,
    week: WEEK,
  };
  const draw = (over: Partial<ShareCardRenderData> = {}, offscreen = false) =>
    render(
      <ShareCardRenderer data={{ ...print, ...over }} offscreen={offscreen} />
    ).container;
  const title = () => document.querySelector("[data-print-title]");

  it("draws a peak for each session, its minutes, and the week's figures", () => {
    const text = draw().textContent ?? "";
    expect(title()).toHaveTextContent("A doubleon Friday");
    for (const said of ["52", "49", "33", "3Sessions", "5.2 km", "9.4 t"])
      expect(text).toContain(said);
    expect(
      screen.getByRole("img", {
        name: "Monday, 52-minute lift. Friday, 49-minute lift. Friday, 33-minute run.",
      })
    ).toBeInTheDocument();
  });

  /* html-to-image copies the DOM, where a shape looked up by its id may
     not be found, and the picture would come out without its lines. */
  it("uses nothing that is found by an id", () => {
    for (const background of ["brand", "colour", "transparent"] as const) {
      const html = draw({ background }).innerHTML;
      expect(html).not.toMatch(/url\(#|<mask|<filter|<linearGradient/);
      cleanup();
    }
  });

  it("hides the minutes, and a hidden count from the title too", () => {
    const text = draw({ hiddenStats: new Set(["minutes"]) }).textContent ?? "";
    expect(text).not.toContain("52");
    expect(title()).toHaveTextContent("A double");
    cleanup();

    const plain = [WEEK[0], WEEK[2]];
    draw({ week: plain, sessionsCount: 2 });
    expect(title()).toHaveTextContent("Twosessions");
    cleanup();
    draw({
      week: plain,
      sessionsCount: 2,
      hiddenStats: new Set(["sessions"]),
    });
    expect(title()).toHaveTextContent("My week");
    expect(title()?.textContent).not.toMatch(/two/i);
  });

  /* The owner, on the first pictures: "What do these mean?" A friend sees
     the picture alone. */
  it("says what its colours and its figures are", () => {
    const key = () => document.querySelector("[data-print-key]")?.textContent;
    draw();
    expect(key()).toBe("LiftsRunsin minutes");
    cleanup();
    draw({ hiddenStats: new Set(["minutes"]) });
    expect(key()).toBe("LiftsRuns");
    cleanup();
    draw({ week: [WEEK[0]] });
    expect(key()).toBe("Liftsin minutes");
    cleanup();
    draw({ week: [{ ...WEEK[0], minutes: null }] });
    expect(key()).toBe("Lifts");
  });

  it("leaves out a sport the week had none of", () => {
    const text =
      draw({ week: [WEEK[0]], sessionsCount: 1, distanceKm: 0 }).textContent ??
      "";
    expect(text).toContain("1Session");
    expect(text).toContain("Lifted");
    expect(text).not.toMatch(/Run/);
  });

  it("rises on screen, and is still in the picture that is taken", () => {
    expect(draw().querySelector(".ds-print-field")).not.toBeNull();
    cleanup();
    expect(draw({}, true).querySelector(".ds-print-field")).toBeNull();
  });

  it("keeps a month's and a year's recap as figures", () => {
    const text = draw({ week: undefined, recapTitle: "My December" });
    expect(title()).toBeNull();
    expect(text.textContent).toContain("My December");
  });
});
