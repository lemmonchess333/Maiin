# Take down an image

For the day someone writes that an intimate picture of them is on Tropos
without their consent. The law gives you **48 hours from their first
message** for the picture and every copy of it, and the Terms and Support
promise the same. They need no account to ask.

**If anyone in it may be under 18, stop here.** Do not copy, forward,
download or delete it. If a child is in danger now, call 999. Report it to
the National Crime Agency's portal, and on the moderation page press **Hide
content** on the report whose reason is "Child safety" (if there is none,
report it in the app yourself with that reason first). That locks it and
keeps it for 13 months: nobody can open it in the app, and the person who
posted it is not told. Send your report within a month, so that the year the
law asks for fits. Signed in as the owner, the page names the folder the
files are in, inside `kept-reports/`, for when the Agency asks for them.

## 1. Write down the time, then answer

The 48 hours started when their message arrived, not when you read it. If
you can already find the picture, take it down first and ask afterwards. If
not, ask where it is: a link, or whose post and when. Never ask them to send
it.

You may leave it up only if it is not an intimate image, or if the person
writing is neither in it nor acting for them. If you are not sure, take it
down and then decide.

## 2. Find it

| The link looks like                         | In Firestore it is                    |
| ------------------------------------------- | ------------------------------------- |
| `https://troposfit.com/activity/ID`         | `activities`, then `ID`               |
| `https://troposfit.com/space/SPACE/post/ID` | `spaces`, `SPACE`, `posts`, then `ID` |

With only a name, sign in at <https://lemmonchess333.github.io/Maiin/> on a
computer and open the post: its address ends the same way. The document's
`authorId` is the account's number, `UID` below.

**Before you remove anything,** see whether the picture has a link of its own:
right-click it, open image in new tab, and try that address in a private
browser window. If it opens there, keep it for the check at the end of
step 3. Many have none.

## 3. Take it down

Firebase console, project `adaptive-fitness-af8bb`.

- **On a post about a workout or a run:** Firestore, `activities`, the
  document, its menu, **Delete document**. The server then removes it from
  every feed and deletes all its photos. Use this and not Hide content,
  which hides the post, closes the links to its photos and maps, and keeps
  the files.
- **In a Space post:** Firestore, the document, its menu, **Delete
  document**. The server then deletes its photo. On the moderation page
  **Hide content** does the same, but only on a report whose reason is
  "Intimate image shared without consent". Under "Child safety" it locks the
  photo instead (see the top). Under any other reason it shuts the photo's
  link and keeps the file for 30 days, so that the decision can be put back.
- **As a profile photo:** the moderation page, the report, **Remove photo and
  name**. It empties `profile-photos/UID/`, the profile, and the copies on
  their posts and comments of the last 90 days. If the page says "Remove
  again to finish", press it again. A report by email is not on that page, so
  first open the person's profile in the app and tap **Report user** yourself.

**Check it.** In Storage, look in the account's folders (step 4 lists them):
the picture must be gone, and if it is not, delete the file there. If step 2
gave you an address, try it in a new
private window: it must not show the picture. A phone that has already
opened it can keep its own copy, which nobody can reach.

## 4. Look for copies

Nothing in Tropos compares pictures, so this is by eye.

- Storage, the same account's three folders: `post-photos/UID/`,
  `space-photos/UID/` and `profile-photos/UID/`. A folder inside the first
  is named after its post, so delete that post as in step 3.
- Anyone else, post or Space the person names. Ask them once.

## 5. Stop it happening again

1. On the
   [moderation page](https://lemmonchess333.github.io/Maiin/admin/moderation),
   the report, **Restrict user**. For a report by email, tap **Report user** on
   the person's profile in the app first, so that there is one.
2. Restricting stops what reaches other people. To close the account to them
   as well: Firebase console, Authentication, the account's row, **Disable
   account**. A phone that is signed in now stays so for up to an hour, so
   look at step 4's folders again the next day.

## 6. Tell them, and keep a note

Write back that it is down and when. If they are an adult, and were when it
was taken, [StopNCII.org](https://stopncii.org) can help stop it spreading
elsewhere. Keep a private note: when they wrote, when it came down, what you
removed. Not the picture.

## Practise once, before release

With a second account and any picture of your own: post it, take it down by
step 3, and do that step's checks. **How long it takes: not timed yet.** Write
it here.

## Where this comes from

The Online Safety Act, sections
[10](https://www.legislation.gov.uk/ukpga/2023/50/section/10) (48 hours, and
copies) and [20A](https://www.legislation.gov.uk/ukpga/2023/50/section/20A)
(who can report, and how), and the
[2026 rules](https://www.legislation.gov.uk/uksi/2026/268/made) on reports
to the National Crime Agency. No lawyer has read this page.
`takeDownPage.test.ts` holds its folders, fields and buttons to the code.
