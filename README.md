# iOS screens

Run https://github.com/lemmonchess333/Maiin/actions/runs/46308633379, of `claude/ios-sim-screens` at `a7e0f8b83527ced7f805129c6784cb5983a63977`.
iPhone 17e, iOS 27.0, Xcode_27.1.0.app (Xcode 27.1 Build version 27A9275 ); Release build against the Firebase emulators.

- `frames/`: the Simulator's screenshots, named by the flows in e2e/ios/
- `contact-sheet.png`: all of them on one page
- `maestro/<flow>/`: Maestro's logs, and its own screenshot of a step that failed
- `console.log`: the web view's console, uncaught errors and refused loads
- `app.log`, `firestore-debug.log`: the app's native log and the Firestore emulator's
