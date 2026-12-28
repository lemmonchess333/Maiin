import { PRO_INCLUDES, FREE_KEEPS } from "@/components/paywall/proIncludesCopy";
import { FREE_DAYS, PHOTO_WORDS } from "@/website/copy";
import { WEB_ACCOUNT } from "@/website/switches";

/**
 * Help's twenty answers. Words between ** are the app's own, a button's or
 * a section's name, and so is each step of `way`: `helpAnswers.test.ts`
 * finds every one of them in the app's source, so a renamed button fails
 * there rather than here in front of someone looking for it.
 */
export interface Answer {
  /** The address that opens it: `/help#cancel`. */
  id: string;
  q: string;
  /** Where in the app, one screen inside the other. */
  way?: readonly string[];
  /** Paragraphs. */
  a: readonly string[];
  list?: readonly string[];
  more?: { to: string; label: string };
  /** Other words people look for it by, for the filter. */
  words?: string;
}

export interface AnswerGroup {
  id: string;
  title: string;
  answers: readonly Answer[];
}

export const ANSWER_GROUPS: readonly AnswerGroup[] = [
  {
    id: "plan",
    title: "Your plan",
    answers: [
      {
        id: "days",
        q: "How do I change my training days?",
        way: ["Settings", "Lift plan", "Weekly layout"],
        a: [
          "Mark each day as a lift, a run, both or neither. You see the week before and after, side by side, and nothing changes until you save it.",
          "To train more or fewer days, change **Lift days per week** above it. For runs, it’s **Runs per week** in **Run plan**.",
        ],
        words: "schedule monday week move rest",
      },
      {
        id: "move",
        q: "Can I move or skip a session?",
        a: [
          "Yes. Open the day on **Train**. A run has **Move to another day** and **Skip this run**. A lift you don’t get to waits for your next lift day, or you can choose **Skip this lift**.",
          "Changed your mind? A skipped session has **Restore to plan**.",
        ],
        words: "missed miss reschedule swap",
      },
      {
        id: "ill",
        q: "I’m ill this week. What do I do?",
        a: [
          "On **Train**, open a day with a run. Your running plan’s card has **Adjust this week**: choose **I’m ill**. With a cold and nothing more, the runs become short and easy. With a fever, chest symptoms, aches or a stomach bug, your runs come off and your lifts wait, until you say you’re better.",
          "See a doctor if you’re getting worse, or it lasts more than two weeks. Chest pain, fainting or trouble breathing: stop, and get medical help now. Tropos can’t tell whether you’re well enough to train.",
          "After a longer break, your first run back is an easy one and the weeks after it build up again. If you come back behind on a race plan, Tropos offers to rebuild the weeks you have left around the same race date.",
        ],
        words: "sick unwell cold injury injured holiday pause break",
      },
      {
        id: "race-date",
        q: "My race date has changed",
        way: ["Settings", "Run plan", "Training for a race"],
        a: [
          "Change the date there and save. The weeks up to it are planned again, and what you’ve already run stays in your history.",
        ],
        words: "postponed event marathon half goal",
      },
    ],
  },
  {
    id: "runs",
    title: "Runs",
    answers: [
      {
        id: "run-stopped",
        q: "My run stopped early",
        a: [
          "Open **Train** and start a run again. If the last one wasn’t saved, Tropos asks **Resume previous run?** with its time and distance, and **Resume run** carries on from there.",
          "If it stopped when your phone locked, your iPhone is only sharing your location while the app is open. Tropos says so before a run, and **Open settings** takes you to the switch.",
        ],
        words: "crash paused lost recording locked screen background battery",
      },
      {
        id: "gps",
        q: "The GPS looks wrong",
        a: [
          "Wait for **GPS ready** before you start, away from tall buildings if you can. The clock starts on that first good fix.",
          "For a line that wanders at the start or the end, open the run and choose **Crop route**. Its distance, pace and splits are worked out again.",
        ],
        words: "distance map route signal wrong pace",
      },
      {
        id: "treadmill",
        q: "How do I log a treadmill run?",
        a: [
          "Turn on **On a treadmill** before you start. There’s no GPS: you type the distance from the treadmill when you finish.",
          "Typed it wrong? **Edit distance** is on the summary until you save the run.",
        ],
        words: "indoor gym distance",
      },
      {
        id: "home",
        q: "How do I hide where I live?",
        way: ["Settings", "Social & privacy", "Privacy zones"],
        a: [
          "Tap **Add a zone**, drag the map until your home is in the circle, and choose how wide it is, from 200 m to 1 km. Whatever falls inside it is cut from a run before the run is saved.",
          "**Hide the first and last 200 m** is on already, for runs you share and files you export.",
        ],
        words: "address privacy map location safe",
      },
    ],
  },
  {
    id: "lifts-and-files",
    title: "Lifts and history",
    answers: [
      {
        id: "weight",
        q: "I lifted a different weight",
        a: [
          "Tap the weight in the set’s row and type what you lifted before you tick it. Once it’s ticked, tap the tick to change it. Your next session starts from what you did, not from what was suggested.",
        ],
        words: "kg lbs reps set suggestion heavier lighter",
      },
      {
        id: "hevy",
        q: "Can I bring my workouts from Hevy or Strong?",
        way: ["Settings", "Account", "Import & export data", "Workouts"],
        a: [
          "Export your workouts from the other app as a CSV file, save it to your iPhone, then choose it here. Tropos says how many it added.",
        ],
        more: { to: "/bring-your-history", label: "Every file Tropos reads" },
        words: "import csv transfer switch",
      },
      {
        id: "import-runs",
        q: "Can I bring my runs from Strava or Garmin?",
        way: ["Settings", "Account", "Import & export data", "Runs"],
        a: [
          "Yes, from the files those apps export. You can choose several at once, and a run that’s already in your history isn’t added twice.",
        ],
        more: { to: "/bring-your-history", label: "Every file Tropos reads" },
        words: "import gpx tcx coros transfer switch",
      },
    ],
  },
  {
    id: "food",
    title: "Food",
    answers: [
      {
        id: "barcode",
        q: "The barcode isn’t found",
        a: [
          "Choose **Describe it** to type what it is, or **Type details** to copy the figures from the pack. Details you type are kept, so the same food is quicker next time.",
          "If the pack is creased, **Type the barcode number** instead.",
        ],
        words: "scan scanner product label missing",
      },
      {
        id: "calories",
        q: "How do I change my calorie target?",
        way: ["Settings", "Nutrition"],
        a: [
          "Your target follows your goal weight and how fast you want to get there, so change those first.",
          "To set your own number, type it in **Override daily target (optional)**. **Reset to calculated** goes back.",
        ],
        words: "kcal goal macros protein lose gain",
      },
      {
        id: "photos",
        q: "Where do my meal photos go?",
        way: ["Settings", "Social & privacy", "AI food analysis"],
        a: [
          `${PHOTO_WORDS} It’s removed from your phone after 90 days, or when you delete the meal.`,
          "The switch here turns reading by AI off. Search, barcodes and typing a meal still work.",
        ],
        more: { to: "/privacy", label: "Privacy Policy" },
        words: "privacy gemini google camera picture ai",
      },
    ],
  },
  {
    id: "pro-and-account",
    title: "Pro and your account",
    answers: [
      {
        id: "pro",
        q: "What does Pro include?",
        a: [FREE_KEEPS, "Pro adds:"],
        list: PRO_INCLUDES,
        more: { to: "/pro", label: "What Pro costs" },
        words: "price subscription free upgrade trial",
      },
      {
        id: "cancel",
        q: "How do I cancel Pro?",
        way: ["Settings", "Account", "Pro", "Manage subscription"],
        a: [
          `That opens your subscription with Apple, where you cancel. Pro stays on until the end of the time you’ve paid for. In the ${String(FREE_DAYS)} free days, cancel at least 24 hours before they end and you pay nothing.`,
          ...(WEB_ACCOUNT
            ? [
                "Paid by card on this website? Sign in at troposfit.com/account and cancel there.",
              ]
            : []),
          "Deleting the app doesn’t cancel a subscription.",
        ],
        words: "stop end subscription renew trial apple",
      },
      {
        id: "refund",
        q: "Can I get a refund?",
        a: [
          "Apple takes the payment for Pro in the App Store, so Apple decides on refunds. Ask at reportaproblem.apple.com with the Apple Account you paid with. We can’t cancel or refund it for you.",
          ...(WEB_ACCOUNT
            ? [
                "Paid by card on this website? Email support@troposfit.com within 14 days of paying, or of a yearly renewal, and we refund all of it.",
              ]
            : []),
        ],
        words: "money back charged payment",
      },
      {
        id: "health",
        q: "How do I connect Apple Health?",
        way: ["Settings", "Apple Health"],
        a: [
          "Tap **Connect**, then choose what to allow. Food checks your activity level against a week of your steps.",
          "If your steps stay at zero, open **Open settings** from the same screen and allow Tropos to read them.",
        ],
        words: "steps watch permission",
      },
      {
        id: "export",
        q: "How do I export my data?",
        way: ["Settings", "Account", "Import & export data"],
        a: [
          "**Export all data** makes one backup file of everything you’ve logged. Workouts, runs, meals and weight can each be a spreadsheet of their own.",
        ],
        more: { to: "/bring-your-history", label: "What’s in each file" },
        words: "download backup csv json leave",
      },
      {
        id: "delete",
        q: "How do I delete my account?",
        way: ["Settings", "Account", "Delete account"],
        a: [
          "This removes your account, workouts, runs, meals, photos and what you’ve posted, and it can’t be undone. Export anything you want to keep first.",
          "If you pay for Pro, cancel it first. Deleting your account doesn’t stop Apple’s payments.",
          ...(WEB_ACCOUNT
            ? [
                "Nor does it stop a card subscription bought on this website. Cancel that at troposfit.com/account before you delete, because you sign in there with this account.",
              ]
            : []),
        ],
        words: "remove close leave gdpr",
      },
    ],
  },
];

export const ANSWERS: readonly Answer[] = ANSWER_GROUPS.flatMap(
  (group) => group.answers
);

/** Whether an answer has every word typed, in its question, its text or
 *  the words people know it by. */
export function matches(answer: Answer, typed: string): boolean {
  const text = [
    answer.q,
    ...answer.a,
    ...(answer.way ?? []),
    ...(answer.list ?? []),
    answer.words ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .replace(/[’']/g, "");
  return typed
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}
