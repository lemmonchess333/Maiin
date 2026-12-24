/**
 * What Pro changed for a person, as the account stores it (`proChanges` on
 * the profile, App1 Q56). Kept apart from proReport.ts so auth.tsx can name
 * the profile field's type without importing the module that reads the
 * profile, which made an import cycle.
 */
export interface ProChange {
  /** The calorie target is the one thing Pro changes that the account keeps;
   *  the word stays so another kind can join it. */
  kind: "calories";
  /** When the change was made, an ISO instant. */
  at: string;
  /** In kcal. */
  from: number;
  to: number;
}
