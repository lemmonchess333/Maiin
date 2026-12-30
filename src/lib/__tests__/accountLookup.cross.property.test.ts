/**
 * Whose account the owner typed, on the moderation page's "Email or profile
 * link" (functions/lib/accountLookup.js): however an address is spaced and
 * capitalised it is the one address Auth stores, and a link the app makes
 * always comes back as the account it was made for.
 */
import { createRequire } from "node:module";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertProperty } from "@/test/property";

const { readWho } = createRequire(import.meta.url)(
  "../../../functions/lib/accountLookup.js"
) as {
  readWho: (typed: unknown) => { uid?: string; email?: string } | null;
};
const { isDocumentId } = createRequire(import.meta.url)(
  "../../../functions/lib/documentId.js"
) as { isDocumentId: (value: unknown) => boolean };

const space = fc.stringMatching(/^[ \t\n]{0,4}$/);

describe("readWho", () => {
  it("reads an address the same however it is spaced and capitalised", () => {
    assertProperty(
      fc.property(
        fc.emailAddress(),
        fc.array(fc.boolean(), { minLength: 80, maxLength: 80 }),
        space,
        space,
        (email, capitals, before, after) => {
          fc.pre(!email.includes("/user/"));
          const typed = [...email]
            .map((c, i) => (capitals[i % 80] ? c.toUpperCase() : c))
            .join("");
          expect(readWho(`${before}${typed}${after}`)).toEqual({
            email: email.toLowerCase(),
          });
        }
      )
    );
  });

  it("reads a link to a profile as the account it is of", () => {
    assertProperty(
      fc.property(
        fc.string({ minLength: 1, maxLength: 60, unit: "grapheme" }),
        fc.constantFrom("", "https://troposfit.com", "Look: https://x.y/Maiin"),
        fc.constantFrom("", "?tab=runs", "#top", "/", " and more"),
        (uid, before, after) => {
          fc.pre(isDocumentId(uid));
          const link = `/user/${encodeURIComponent(uid)}`;
          expect(readWho(`${before}${link}${after}`)).toEqual({ uid });
        }
      )
    );
  });

  it("answers an address, an account or nothing, whatever is typed", () => {
    assertProperty(
      fc.property(fc.anything(), (typed) => {
        const who = readWho(typed);
        if (who === null) return;
        expect(Object.keys(who)).toHaveLength(1);
        if (who.uid !== undefined) expect(isDocumentId(who.uid)).toBe(true);
      })
    );
  });
});
