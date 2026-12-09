// @vitest-environment jsdom
/**
 * What a phone remembers of the lighter-week offer, and what Train draws
 * from it before the week's figures are read.
 *
 * The offer's banner opened above the day's list on every visit, after
 * the list was drawn, because its figures answer late. An offer drawn
 * once is kept for its week, so a later visit draws it in place at once.
 * These hold the rules that keep that from ever drawing an offer the
 * read, a dismissal or the plan has ruled out.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  keepLighterWeekOfferRecord,
  lighterWeekOfferToDraw,
  lighterWeekOfferToKeep,
  readLighterWeekOfferRecord,
  rememberedLighterWeekOffer,
} from "../lighterWeekOfferMemory";

const OFFER = {
  reason:
    "You trained hard this week and recovered less. A lighter week halves your sets, at the same weights.",
};
const OTHER = {
  reason:
    "Two hard weeks in a row. A lighter week halves your sets, at the same weights.",
};

/** The record a read with this offer leaves, in week `week`. */
const kept = (week: string, offer = OFFER) => {
  const record = lighterWeekOfferToKeep({
    unread: false,
    offer,
    dismissed: false,
    week,
  });
  if (typeof record !== "string") throw new Error("nothing was kept");
  return record;
};

/** A visit before the read answers, with nothing in the way. */
const unreadVisit = {
  unread: true,
  offer: null,
  dismissed: false,
  canStand: true,
};

beforeEach(() => {
  localStorage.clear();
});

describe("remembering an offer", () => {
  it("keeps the week and the sentence of an offer the read made", () => {
    expect(rememberedLighterWeekOffer(kept("w6"), "w6")).toEqual({
      week: "w6",
      reason: OFFER.reason,
    });
  });

  it("reads it back in the same week, for the same account", () => {
    keepLighterWeekOfferRecord("u1", kept("w6"));
    expect(
      rememberedLighterWeekOffer(readLighterWeekOfferRecord("u1"), "w6")
    ).toEqual({ week: "w6", reason: OFFER.reason });
  });

  it("reads another week's as nothing", () => {
    expect(rememberedLighterWeekOffer(kept("w6"), "w7")).toBeNull();
  });

  it("reads another account's as nothing", () => {
    keepLighterWeekOfferRecord("u1", kept("w6"));
    expect(readLighterWeekOfferRecord("u2")).toBeNull();
  });

  it("reads nothing, and a record it cannot read, as nothing", () => {
    expect(rememberedLighterWeekOffer(null, "w6")).toBeNull();
    for (const record of ["", "not json", "null", "7", '{"week":"w6"}']) {
      expect(rememberedLighterWeekOffer(record, "w6"), record).toBeNull();
    }
  });

  it("keeps the sentence the offer has now when it changed", () => {
    keepLighterWeekOfferRecord("u1", kept("w6"));
    keepLighterWeekOfferRecord("u1", kept("w6", OTHER));
    expect(
      rememberedLighterWeekOffer(readLighterWeekOfferRecord("u1"), "w6")?.reason
    ).toBe(OTHER.reason);
  });
});

describe("what Train draws before the read answers", () => {
  const remembered = rememberedLighterWeekOffer(kept("w6"), "w6");

  it("draws the remembered offer, with its sentence", () => {
    expect(lighterWeekOfferToDraw({ ...unreadVisit, remembered })).toEqual(
      expect.objectContaining({ reason: OFFER.reason })
    );
  });

  it("draws nothing when nothing was remembered", () => {
    expect(
      lighterWeekOfferToDraw({ ...unreadVisit, remembered: null })
    ).toBeNull();
  });

  it("draws nothing once the week's offer was dismissed", () => {
    expect(
      lighterWeekOfferToDraw({ ...unreadVisit, remembered, dismissed: true })
    ).toBeNull();
  });

  it("draws nothing when the plan rules an offer out", () => {
    // No lighter week can be taken now, or the race's taper is under way.
    expect(
      lighterWeekOfferToDraw({ ...unreadVisit, remembered, canStand: false })
    ).toBeNull();
  });
});

describe("once the read has answered", () => {
  const remembered = rememberedLighterWeekOffer(kept("w6"), "w6");
  const read = { unread: false, dismissed: false, canStand: true };

  it("draws the read's offer, not the remembered one", () => {
    expect(
      lighterWeekOfferToDraw({ ...read, offer: OTHER, remembered })
    ).toEqual(OTHER);
  });

  it("draws nothing for a withdrawn offer, whatever was remembered", () => {
    expect(
      lighterWeekOfferToDraw({ ...read, offer: null, remembered })
    ).toBeNull();
  });
});

describe("what the phone keeps", () => {
  const visit = { unread: false, dismissed: false, week: "w6" };

  it("leaves what it has while the week is unread", () => {
    keepLighterWeekOfferRecord("u1", kept("w6"));
    keepLighterWeekOfferRecord(
      "u1",
      lighterWeekOfferToKeep({ ...visit, unread: true, offer: null })
    );
    expect(
      rememberedLighterWeekOffer(readLighterWeekOfferRecord("u1"), "w6")
    ).not.toBeNull();
  });

  it("forgets a withdrawn offer", () => {
    keepLighterWeekOfferRecord("u1", kept("w6"));
    keepLighterWeekOfferRecord(
      "u1",
      lighterWeekOfferToKeep({ ...visit, offer: null })
    );
    expect(readLighterWeekOfferRecord("u1")).toBeNull();
  });

  it("forgets a dismissed offer, before the read answers and after", () => {
    for (const unread of [true, false]) {
      keepLighterWeekOfferRecord("u1", kept("w6"));
      keepLighterWeekOfferRecord(
        "u1",
        lighterWeekOfferToKeep({
          ...visit,
          unread,
          offer: unread ? null : OFFER,
          dismissed: true,
        })
      );
      expect(readLighterWeekOfferRecord("u1"), String(unread)).toBeNull();
    }
  });

  it("forgets only the one account's", () => {
    keepLighterWeekOfferRecord("u1", kept("w6"));
    keepLighterWeekOfferRecord("u2", kept("w6"));
    keepLighterWeekOfferRecord(
      "u1",
      lighterWeekOfferToKeep({ ...visit, offer: null })
    );
    expect(readLighterWeekOfferRecord("u2")).not.toBeNull();
  });
});
