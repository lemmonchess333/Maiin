# If people's data is lost or seen by the wrong person

One page to follow on the day. It is a working plan, not legal advice, and no
lawyer has checked it. The owner keeps the signed copy, with names, phone
numbers and the ICO registration number, outside this repository and outside
the account that might be locked.

**What counts.** People's data that was lost, changed, deleted, shown to
someone who should not have seen it, or taken. A mistake counts. So does a
bad delete.

**The clock.** 72 hours from the moment you know, nights and weekends
included. Write that time down before anything else.

1. **First hour: stop it.** Use a switch, put the release back or change the
   key: `docs/ops/undo-a-release.md` says which. Do not delete the evidence.
   Save the logs, the times and what you saw.
2. **First day: find out** what data, whose, about how many people, since
   when, and who could have seen it. If it happened at Google, Apple,
   RevenueCat or Resend, ask them in writing.
3. **Decide,** and write down why.

   | How bad could it be for them?                                                          | Tell the ICO?        | Tell the people?        |
   | -------------------------------------------------------------------------------------- | -------------------- | ----------------------- |
   | Harm is unlikely. _A reply with nothing private in it went to the wrong person_        | No. Record it        | No                      |
   | Harm is possible. _Email addresses were seen by someone who should not have seen them_ | Yes, within 72 hours | A good idea             |
   | Serious harm is likely. _Health details, or routes that show where people live_        | Yes, within 72 hours | Yes, as soon as you can |

   If you are not sure, tell the ICO.

4. **Tell the ICO,** the UK's data regulator: ico.org.uk, "Report a breach",
   or 0303 123 1113. Say what happened, about how many people and records,
   what it could lead to, what you have done, and who to contact. You can
   send what you know now and the rest later. If it is later than 72 hours,
   say why.
5. **Tell the people,** by email, in plain words. The app has no button that
   writes to everyone: export the addresses from Firebase Authentication and
   send through Resend, each person on their own.

   > On [date], [what happened]. It involved your [kinds of data]. It did not
   > involve [what was safe]. This could mean [what might happen]. We have
   > [what we did]. You can [one or two things to do]. I'm sorry. Reply to
   > this email and I'll answer you myself. [Name], Tropos

6. **Write it down, every time,** even when you told nobody: what happened
   and when, when you knew, what data and whose, what it caused, what you
   did, who you told and why. The law asks for this record.

**Outside the UK.** This plan is for the UK, where Tropos is sold first.
Before the app is sold in the EU, add the EU: without an office there, each
country whose people are affected has its own regulator to tell, in the same
72 hours. Before the US, add the FTC's rule for health apps: tell the people
within 60 days, and the FTC at the same time when 500 or more are affected.

_Law: UK GDPR [Article 33](https://www.legislation.gov.uk/eur/2016/679/article/33)
and [Article 34](https://www.legislation.gov.uk/eur/2016/679/article/34);
[EDPB Guidelines 9/2022](https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-92022-personal-data-breach-notification-under_en),
paragraph 73; [FTC Health Breach Notification Rule](https://www.ftc.gov/legal-library/browse/rules/health-breach-notification-rule)._
