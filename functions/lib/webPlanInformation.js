/**
 * What a person must be told about Tropos Pro bought on troposfit.com: the
 * "full pre-contract information" of the UK's subscription rules (DMCC Act
 * 2024, Schedule 23 Parts 1 and 2, in force from 1 January 2027), in the
 * order a buyer needs it.
 *
 * It is said twice, in the same words: on troposfit.com/pro/information
 * before they pay (src/lib/webPlanInformation.ts, the page's own copy) and
 * in the confirmation email after (webSubscriptionEmail.js), because the
 * law wants it in writing on something they can keep. The two copies are
 * held together by src/lib/__tests__/webPlanInformation.cross.test.ts.
 *
 * The seller's address is a setting, WEB_SELLER_ADDRESS (one line, commas
 * between its parts), because it is the owner's to choose. The Hosting
 * build refuses to sell without it (scripts/check-web-env.mjs).
 */

/** The page every email points at. */
const WEB_ACCOUNT_URL = "https://troposfit.com/account";
const SUPPORT_EMAIL = "support@troposfit.com";
/** The trader, as Terms section 13 names him. */
const SELLER_NAME = "Myles Kennedy, trading as Tropos";
/** Days to change your mind after paying, and after each yearly renewal. */
const WEB_REFUND_DAYS = 14;

/** What Pro adds: the app's own lines (PRO_INCLUDES, proIncludesCopy.ts). */
const WEB_PRO_INCLUDES = Object.freeze([
  "Meals read from a photo, a label or your own words, up to 15 a day",
  "A calorie target that adapts to you",
  "Half marathon, marathon and ultra plans beyond week 1",
  "Macros that shift with your training",
  "Charts beyond 3 months, plus your score’s 12-week trend and breakdown",
  "Readiness from your sleep and heart rate in Apple Health",
]);

/** Pounds, as the app writes them: "£39.99". */
function formatPounds(amount) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(amount);
}

/**
 * The information, as sections of a heading, paragraphs and sometimes a
 * list. `yearly` is the year's price in pounds; `sellerAddress` is the
 * trader's business address, left out while it is not set.
 *
 * @param {{ yearly: number, sellerAddress?: string }} args
 * @returns {{ id: string, title: string, paragraphs: string[], list?: string[] }[]}
 */
function webPlanInformation({ yearly, sellerAddress = "" }) {
  const price = formatPounds(yearly);
  const perMonth = formatPounds(yearly / 12);
  const address = sellerAddress.trim();
  const seller = address ? `${SELLER_NAME}, ${address}` : SELLER_NAME;
  return [
    {
      id: "what",
      title: "What you’re buying",
      paragraphs: [
        "One year of Tropos Pro, a paid addition to the free Tropos app, for people who live in the UK. Pro adds:",
      ],
      list: [...WEB_PRO_INCLUDES],
    },
    {
      id: "needs",
      title: "What you need",
      paragraphs: [
        "An iPhone with iOS 15.4 or later, the Tropos app and the Tropos account you pay from. Meal reading needs an internet connection, and readiness from sleep and heart rate needs a watch or another device that saves both to Apple Health.",
        "The calorie target starts to adapt after about 14 days of weigh-ins and meals, and readiness after 7 nights in Apple Health.",
        "Pro turns on for that account once your payment has gone through, usually within a few minutes. Nothing is posted to you and there is no delivery charge.",
      ],
    },
    {
      id: "price",
      title: "What it costs",
      paragraphs: [
        `${price} when you subscribe, then ${price} every year until you cancel. That comes to ${perMonth} a month. The least you can pay in total is ${price}.`,
        "You can pay by card, Apple Pay or Google Pay. RevenueCat runs the payment page for us and Stripe takes the payment. Tropos never receives your card details.",
        "There is no free trial here. New subscribers can start one in the iPhone app.",
      ],
    },
    {
      id: "renewal",
      title: "It renews until you cancel",
      paragraphs: [
        "Your subscription carries on for another year at the end of each year, and you pay for that year on the day it renews. There is no minimum period beyond the year you have paid for.",
        "We email you twice before each renewal: about 30 days before, and again 7 to 10 days before.",
        "If a renewal payment doesn’t go through, it is tried again for up to 30 days. If none goes through, the subscription ends and we email you to say so.",
        "If the price changes, the new price applies from a later renewal, never to a year you have already paid for. We email you at least 30 days before, so you can cancel first.",
      ],
    },
    {
      id: "cancel",
      title: "How to cancel the renewal",
      paragraphs: [
        `Go to ${WEB_ACCOUNT_URL}, sign in and open “Cancel, change card or get invoices”. You can do it at any time and you don’t have to give notice. Cancel before the renewal day and you won’t pay again. Pro stays on until the year you have paid for ends.`,
        `If your account page has no button to cancel, which can happen after a renewal payment has failed, use the link in the payment emails sent to the address you paid with. Or write to ${SUPPORT_EMAIL} and we’ll cancel it for you.`,
        "Deleting your Tropos account or the app does not cancel the subscription, so cancel it first.",
      ],
    },
    {
      id: "refund",
      title: `${WEB_REFUND_DAYS} days to change your mind`,
      paragraphs: [
        `You can cancel for a full refund within ${WEB_REFUND_DAYS} days, without giving a reason. The ${WEB_REFUND_DAYS} days start on the day you subscribe and end ${WEB_REFUND_DAYS} days after it: subscribe on 1 March and the last day is 15 March.`,
        `You have the same right each time the subscription renews for a year, for ${WEB_REFUND_DAYS} days from the renewal day. We email you on that day to say so.`,
        `To use it, email ${SUPPORT_EMAIL} or write to the address below and say that you want to cancel. You can use the form at the end, but any clear message will do. It is enough to send it before the ${WEB_REFUND_DAYS} days are over.`,
        `We refund the whole payment to the card or wallet you paid with, within ${WEB_REFUND_DAYS} days of your message. Nothing is taken off for the days you used Pro, and Pro turns off when the refund is made. You don’t lose this right by using Pro.`,
        "Stopping the renewal on your account page is a different thing: it keeps Pro on until the year ends and refunds nothing.",
      ],
    },
    {
      id: "rights",
      title: "Your legal rights",
      paragraphs: [
        "Under the Consumer Rights Act 2015, what we supply must be as described, fit for purpose and of satisfactory quality, and any service must be carried out with reasonable care and skill. If it isn’t, you can ask us to put it right, and you may be entitled to some or all of your money back. Nothing on this page takes those rights away. Citizens Advice can tell you more about them.",
      ],
    },
    {
      id: "help",
      title: "If something goes wrong",
      paragraphs: [
        `Email ${SUPPORT_EMAIL}. We usually reply within a couple of days. If you’re not happy with the answer, say so in your reply and we’ll look at it again.`,
      ],
    },
    {
      id: "seller",
      title: "Who sells it",
      paragraphs: [`${seller}. Email ${SUPPORT_EMAIL}.`],
    },
    {
      id: "form",
      title: "Cancellation form",
      paragraphs: [
        `Fill this in and send it to ${SUPPORT_EMAIL} only if you want to cancel within the ${WEB_REFUND_DAYS} days.`,
        `To ${seller}, ${SUPPORT_EMAIL}:`,
        "I give notice that I cancel my contract for Tropos Pro.",
      ],
      list: [
        "Subscribed or renewed on:",
        "Name:",
        "Address:",
        "Email address of your Tropos account:",
        "Date:",
      ],
    },
  ];
}

module.exports = {
  WEB_ACCOUNT_URL,
  SUPPORT_EMAIL,
  SELLER_NAME,
  WEB_REFUND_DAYS,
  WEB_PRO_INCLUDES,
  formatPounds,
  webPlanInformation,
};
