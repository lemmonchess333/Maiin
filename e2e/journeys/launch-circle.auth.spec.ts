/**
 * Joining a Circle with an invite code, through the real joinGoalSpace
 * handler. The Circle itself is seeded: starting one is a second callable
 * and a second person's screen, and the join is the launch path.
 */
import { test, expect } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import {
  deleteAccount,
  nextWeekday,
  openJourney,
  openTab,
  pageErrors,
  setUpPlan,
  signUp,
  type JourneyAccount,
} from "../helpers/journey";
import { resetNodeClock } from "../helpers/nodeClock";
import { emulatorAdmin, routeRealCallables } from "../helpers/realCallables";
import { CIRCLE, TABS } from "../../src/test/journeyScreens";

const SPACE_ID = "launch-circle-1";
const CODE = "K7P49M2H";
const TITLE = "Launch Circle";

test("Join with code puts a new account in the Circle", async ({ page }) => {
  test.skip(!emulatorActive, "needs the local emulators");
  test.setTimeout(8 * 60_000);
  const start = nextWeekday(1);
  let account: JourneyAccount | null = null;
  const { db } = emulatorAdmin();
  try {
    await openJourney(page, start);
    await routeRealCallables(page, ["joinGoalSpace"]);
    account = await signUp(page, "launch-circle");
    await setUpPlan(page, {
      aim: "Get stronger",
      activity: "Strength first",
      liftDays: "3",
      liftMinutes: "60 min",
      equipment: "Full gym",
      experience: "Some experience",
      weightKg: 80,
      heightCm: 178,
      sex: "Male",
      birthYear: 1995,
    });

    const now = Date.now();
    await db.doc(`goalSpaces/${SPACE_ID}`).set({
      id: SPACE_ID,
      type: "strength_block",
      title: TITLE,
      visibility: "invite_only",
      ownerId: "launch-circle-owner",
      memberCount: 1,
      maxMembers: 8,
      targetDate: null,
      active: true,
      inviteCode: CODE,
      inviteCodeExpiresAt: now + 7 * 86_400_000,
      createdAt: now,
    });
    await db.doc(`goalSpaceInvites/${CODE}`).set({
      spaceId: SPACE_ID,
      createdAt: now,
      expiresAt: now + 7 * 86_400_000,
    });
    await db.doc(`goalSpaces/${SPACE_ID}/members/launch-circle-owner`).set({
      uid: "launch-circle-owner",
      displayName: "Circle Owner",
      photoURL: null,
      role: "owner",
      joinedAt: now,
    });

    await openTab(page, TABS.social);
    await page
      .getByRole("button", { name: CIRCLE.joinWithCode, exact: true })
      .click();
    await page
      .getByRole("textbox", { name: CIRCLE.inviteCode, exact: true })
      .fill("K7P4-9M2H");
    await page.getByRole("button", { name: CIRCLE.join, exact: true }).click();
    await expect(page.getByText(CIRCLE.joined)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(TITLE).first()).toBeVisible({
      timeout: 20_000,
    });
    const member = await db
      .doc(`goalSpaces/${SPACE_ID}/members/${account.uid}`)
      .get();
    expect(member.exists, "the join wrote the membership").toBe(true);
    expect(pageErrors(page), "no error on the page").toEqual([]);
  } finally {
    resetNodeClock();
    await db
      .recursiveDelete(db.doc(`goalSpaces/${SPACE_ID}`))
      .catch(() => undefined);
    await db
      .doc(`goalSpaceInvites/${CODE}`)
      .delete()
      .catch(() => undefined);
    if (account) await deleteAccount(page, account);
  }
});
