/** Apple Health nested settings page: what Tropos reads from Health, and
 *  the runs it can write there when export is on. */
import SettingsSection from "@/components/settings/SettingsSection";
import HealthSection from "@/components/settings/HealthSection";

export default function SettingsHealth() {
  return (
    <SettingsSection
      title="Apple Health"
      subtitle="Turn on only the Health choices you want."
      section="health"
    >
      <HealthSection inline />
    </SettingsSection>
  );
}
