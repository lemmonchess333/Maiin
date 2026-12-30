import { useEffect } from "react";
import { useUid } from "@/lib/auth";
import { useCustomExercises } from "@/lib/customExercises";
import { keepCopyingUp } from "@/lib/phoneListsCopyUp";

/**
 * Drawn first in the signed-in app, and draws nothing.
 *
 * `getExerciseById` has to know the exercises a person made before the first
 * screen that names one is drawn, with or without a signal, and any screen
 * can be that one: a workout, a past session, Home. Reading them here, ahead
 * of every screen, is what tells it, and keeps them live while the app is
 * open.
 *
 * It also moves what this phone kept before the account had it, once.
 */
export default function AccountListsRoot() {
  const uid = useUid();
  useCustomExercises(uid);
  useEffect(() => (uid ? keepCopyingUp(uid) : undefined), [uid]);
  return null;
}
