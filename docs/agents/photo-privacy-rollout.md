# Photos other people see: how the change goes live

Read before releasing, or rolling back, any part of "A photo is checked
before it is kept" (`docs/data-model.md`). Written 29 December 2026. Nothing
here has been released, and no stored photo, link or post has been changed.

## What was wrong

- The app wrote a photo to Storage, then asked for it to be checked. Until
  the answer came, an unchecked photo stood where a signed-in stranger
  holding its path could read it.
- Whoever may read a file through `storage.rules` may also have Storage make
  a permanent link to it. A follower could make one for a followers-only
  photo, and it opened with no sign-in after the post was made private.
- Every post stored such a link (a download token) for its photos and maps.

## Four stages, in order

Each waits for the owner. Stages 1 and 2 can go in one pull request: a
release puts the rules and the server out first, and the site only once they
have succeeded (`deploy-production.yml`), and phones get stage 2 with the
next TestFlight build. Stages 3 and 4 are each their own, because the phones
in testers' hands change last. Once a phone has a build with stage 2, stage 1
is not undone: it is what that build posts and reads photos through.

| Stage           | What ships                                                                                                                                                              | What an older build sees                                                                                         | Undo                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1. Server       | `uploadPhoto`, `readActivityMedia`, `readReportedActivityMedia`; `storage.rules` gives a file to its uploader alone                                                     | Nothing changes: it uploads, and shows photos by the links posts store                                           | Revert the functions. Leave the rule: no screen reads another person's file                               |
| 2. App          | Photos go up through `uploadPhoto` and are read through `readActivityMedia`                                                                                             | A new post's photo is a grey tile, and its map is the drawn route: the post stores an address with no link in it | Revert the app. Posts made meanwhile keep their photos on the server; the old app draws the tile for them |
| 3. Strict rules | No client reads or writes the four folders; a post may name an address only                                                                                             | It can add no photo to a post, a Space or a profile. Wait until every tester has a build from stage 2            | Revert the rules                                                                                          |
| 4. Old links    | The tokens on photos and maps stored before stage 2 are taken off, and those posts store the address alone. **Not written, and not to be run without the owner's word** | The photo on an older post becomes the grey tile in a build from before stage 2                                  | None: a token taken off cannot be put back, though the photo itself is untouched                          |

Before stage 3, the `screenPhoto` callable still serves older builds. After
it nothing calls it, and it can be deleted.

## What stage 4 would do

Until it runs, a link someone already has goes on opening. It would:

1. count, reading only, the files under `post-photos/` and `route-maps/`
   that carry `firebaseStorageDownloadTokens`, and the posts whose `photos`
   or `routeMap` hold a `?`;
2. take the token off each file, and the query off each post, one post at a
   time, checking each file still reads through `readActivityMedia`;
3. count again, and expect none.

It cannot reach a copy already saved or held in a cache. The app
stored those files to be cached for a year, so a link that was opened may go
on showing its photo for as long as that cache keeps it. Photos kept since
stage 2 are marked not to be cached.

## What only a real project can prove

The emulators answered the rest. These four need a Firebase project that
holds no one's data: a new one, two made-up accounts, a drawn picture.
Never the live project, and never a person's photo.

- [ ] **A file kept with no token gains none.** Upload a post photo, then
      read its metadata after an hour, after opening it in the Firebase
      console's file list in another tab, and after `readActivityMedia` has
      served it. Passing: `firebaseStorageDownloadTokens` is absent each
      time. The console may add one when a person opens a file there: if it
      does, write here that nobody opens a post's photo in the console.
- [ ] **The address opens nothing.** Fetch it bare, with `?alt=media`, and
      with a made-up token, signed out and as the other account. Passing:
      403 each time. `getDownloadURL` as the uploader, a follower and a
      stranger is refused once stage 3's rules are on.
- [ ] **A kept photo is never written over.** Send the same upload twice at
      once, then a different picture under the same id. Passing: one file,
      one generation, the first picture. The emulator ignores
      `ifGenerationMatch`, so only `photoUpload.test.js` holds this today.
- [ ] **Cloud Vision answers in time.** Ten uploads of a 1600 px photo on a
      phone network. Passing: each is answered within the callable's
      timeout, and a refused one leaves no file and no line naming the
      picture's contents in the log.

Then on a phone, from a TestFlight build made after stage 2: a follower sees
a followers-only photo, the author removes the follower, and it is gone the
next time the post is opened.

## What people notice

- A post's photos and map arrive through a function, so they come a moment
  later than a link did, and a post opened offline shows the grey tile.
- Each view of a photo is one function call and one read of the file, about
  20 US dollars a month at 1,000 people a day (an estimate from list prices,
  not a measurement). An account may read 240 a minute, counted without a
  transaction (`isOverCount`, `functions/rateLimiter.js`): counted in one,
  photos asked for together queued, and twelve took 3.5 seconds.
- Space photos and profile photos stay links. Anyone with an account may see
  them, and the file goes with its post, or with the next profile photo.
