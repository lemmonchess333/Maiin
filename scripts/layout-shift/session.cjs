// What a saved session keeps, for login.cjs and warm.cjs.

// Keeps the sign-in and whatever the app itself stored, and drops
// Firestore's copy of the data, so every page is measured reading from the
// server, as an open on a slow connection does.
function withoutFirestoreCopy(session) {
  for (const origin of session.origins) {
    origin.localStorage = (origin.localStorage || []).filter(
      (item) => !item.name.startsWith("firestore_")
    );
    origin.indexedDB = (origin.indexedDB || []).filter(
      (database) => database.name === "firebaseLocalStorageDb"
    );
  }
  return session;
}

module.exports = { withoutFirestoreCopy };
