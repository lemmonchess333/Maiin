import { describe, expect, it } from "vitest";
import {
  TRAY_NOTIFICATION_TYPES,
  type NotificationItem,
} from "@/hooks/useNotifications";
import { addLocalDays } from "../dateHelpers";
import {
  inboxDays,
  inboxSentence,
  inboxTime,
  isFromPerson,
} from "../inboxLine";

const item = (more: Partial<NotificationItem> = {}): NotificationItem => ({
  id: "n",
  type: "kudos",
  fromUserId: "u-alex",
  fromName: "Alex Reid",
  message: "Alex Reid gave you props",
  createdAt: new Date(),
  ...more,
});

describe("inboxSentence", () => {
  it("takes the name off the front of what the server wrote", () => {
    expect(inboxSentence(item())).toEqual({
      name: "Alex Reid",
      say: "gave you props",
    });
  });

  it("leaves whole a sentence that does not open on the sender", () => {
    expect(inboxSentence(item({ message: "Props!" }))).toEqual({
      name: undefined,
      say: "Props!",
    });
    // A name that only starts the same is not theirs.
    expect(
      inboxSentence(item({ fromName: "Al", message: "Alex gave you props" }))
    ).toEqual({ name: undefined, say: "Alex gave you props" });
  });

  it("says run or workout once the post is read, for a comment on one", () => {
    const comment = item({
      type: "comment",
      message: "Alex Reid commented on your activity",
    });
    expect(inboxSentence(comment).say).toBe("commented on your activity");
    expect(inboxSentence(comment, "run").say).toBe("commented on your run");
    expect(inboxSentence(comment, "lift").say).toBe(
      "commented on your workout"
    );
    expect(inboxSentence(item(), "run").say).toBe("gave you props");
  });

  it("has words of its own for every kind, and no name for news from nobody", () => {
    for (const type of TRAY_NOTIFICATION_TYPES) {
      const n = item({ type, message: undefined });
      const { name, say } = inboxSentence(n);
      expect(say, type).toMatch(/\w{3}/);
      expect(name, type).toBe(isFromPerson(n) ? "Alex Reid" : undefined);
      if (!isFromPerson(n)) expect(say, type).not.toContain("Alex");
    }
  });

  it("says Someone for a person whose name was not stored", () => {
    expect(
      inboxSentence(item({ fromName: undefined, message: undefined })).say
    ).toBe("Someone gave you props");
  });
});

describe("inboxTime", () => {
  const now = new Date(2026, 11, 23, 15, 30, 0);
  const before = (ms: number) => new Date(now.getTime() - ms);
  const on = (days: number, hour = 9) => {
    const d = addLocalDays(now, -days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };

  it.each([
    [before(20_000), "just now"],
    [before(-5_000), "just now"],
    [before(60_000), "1 min ago"],
    [before(26 * 60_000), "26 min ago"],
    [before(15 * 3_600_000), "15 h ago"],
    [on(1, 23), "yesterday"],
    [on(2), "Monday"],
    [on(6), "Thursday"],
    [on(7), "16 Dec"],
    [new Date(2025, 11, 30, 9), "30 Dec 2025"],
  ])("%s is %s", (date, words) => {
    expect(inboxTime(date, now).replace(/\u00a0/g, " ")).toBe(words);
  });
});

describe("inboxDays", () => {
  it("parts the reader's own today from before it, in the order given", () => {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const at = (id: string, createdAt: Date | null) => item({ id, createdAt });
    const { today, earlier } = inboxDays([
      at("stamping", null),
      at("now", new Date()),
      at("midnight", midnight),
      at("last night", new Date(midnight.getTime() - 1)),
      at("old", new Date(midnight.getTime() - 9 * 86_400_000)),
    ]);
    expect(today.map((n) => n.id)).toEqual(["stamping", "now", "midnight"]);
    expect(earlier.map((n) => n.id)).toEqual(["last night", "old"]);
  });
});
