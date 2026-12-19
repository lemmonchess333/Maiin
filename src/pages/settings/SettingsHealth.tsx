/** Apple Health nested settings page: steps, runs added from Health, and
 *  Watch runs and export in a build with connected training. */
import SettingsSection from "@/components/settings/SettingsSection";
import HealthSection from "@/components/settings/HealthSection";
import { CONNECTED_TRAINING_RELEASED } from "@/lib/connectedTrainingRelease";

export default function SettingsHealth() {
  return (
    <SettingsSection
      title="Apple Health"
      subtitle={
        CONNECTED_TRAINING_RELEASED
          ? "Steps, runs, Apple Watch, workout export"
          : "Steps, and runs from Apple Health"
      }
      section="health"
    >
      <HealthSection inline />
    </SettingsSection>
  );
}
