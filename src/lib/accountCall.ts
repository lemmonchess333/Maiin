/**
 * A server call made for one account.
 *
 * `httpsCallable` sends the token of whoever is signed in when it is called.
 * A save that waits first (setup reading the account, a plan being built, a
 * retry after a timeout) may be sent after another person has signed in on
 * the same phone, and would then write the first person's answers to the
 * second's account.
 *
 * So the call is made only while the account it is for is signed in, it
 * names that account, and the server refuses one that arrives with another
 * account's token (functions/lib/expectedAccount.js). A call already sent
 * keeps the token it was sent with and finishes for its own account; its
 * answer belongs to that account's screens, so once the account has changed
 * it comes back as an `AccountChangedError` and nothing is said about it.
 */
import { httpsCallable } from "firebase/functions";
import { auth } from "@/lib/firebase";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";

/** The account a piece of work was for is no longer the one signed in. */
export class AccountChangedError extends Error {
  /** Whether the server had already done what was asked. */
  readonly done: boolean;
  constructor(done = false) {
    super("The account changed while this was being saved.");
    this.name = "AccountChangedError";
    this.done = done;
  }
}

/** Whether `uid` is the account signed in now. */
export function isAccount(uid: string): boolean {
  return auth.currentUser?.uid === uid;
}

/** Throws unless `uid` is signed in. For the steps after an `await`. */
export function assertAccount(uid: string, done = false): void {
  if (!isAccount(uid)) throw new AccountChangedError(done);
}

/** Calls `name` for the account `uid`, and answers only while it is signed
 *  in: otherwise rejects with `AccountChangedError`. */
export async function callForAccount<Request extends object, Response>(
  uid: string,
  name: string,
  request: Request
): Promise<Response> {
  assertAccount(uid);
  let data: Response;
  try {
    ({ data } = await httpsCallable<
      Request & { expectedUid: string },
      Response
    >(
      getFirebaseFunctions(),
      name
    )({ ...request, expectedUid: uid }));
  } catch (err) {
    assertAccount(uid);
    throw err;
  }
  assertAccount(uid, true);
  return data;
}
