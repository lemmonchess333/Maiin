/** Apple Health nested settings page: what Tropos reads from Health, and
 *  what it writes there in a build with connected training. */
import SettingsSection from "@/components/settings/SettingsSection";
import HealthSection from "@/components/settings/HealthSection";

export default function SettingsHealth() {
  return (
    <SettingsSection
      title="Apple Health"
      subtitle="Tropos reads only what you turn on here."
      section="health"
    >
      <HealthSection inline />
    </SettingsSection>
  );
}
