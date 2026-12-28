/** Who has signed in on the account pages, with nothing of Firebase in it. */
export type Provider = "apple" | "google";

export interface SiteUser {
  uid: string;
  email: string | null;
  /** They have opened a link sent to it, or Apple or Google vouches for it. */
  emailVerified: boolean;
  createdAt?: string;
  lastSignInAt?: string;
  token: () => Promise<string>;
}

/** What a sign-in came to: whether it made the account just now. */
export interface SignedIn {
  isNew: boolean;
}

/**
 * Whether the sign-in that has just finished made this account, so that
 * nobody has ever used it. Apple and Google make one for anybody who signs
 * in, and an account made here has no plan and could buy nothing, so it is
 * taken away again. Every part has to say so: the sign-in itself, two
 * times that are the same to the second, and a server that has looked and
 * found no profile. The opposite mistake deletes a customer.
 */
export function isJustMade(
  signedIn: SignedIn | null,
  user: Pick<SiteUser, "createdAt" | "lastSignInAt">,
  hasProfile: boolean
): boolean {
  return (
    signedIn?.isNew === true &&
    !hasProfile &&
    user.createdAt !== undefined &&
    user.createdAt === user.lastSignInAt
  );
}
