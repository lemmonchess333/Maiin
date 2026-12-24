import { ShoeIcon } from "@/components/icons/TroposIcons";
import AccordionSection from "@/components/AccordionSection";
import ShoesManager from "@/components/settings/ShoesManager";

interface ShoesSectionProps {
  inline?: boolean;
}

export default function ShoesSection({
  inline = false,
}: ShoesSectionProps = {}) {
  return (
    <AccordionSection
      inline={inline}
      icon={<ShoeIcon className="size-5 text-primary" />}
      title="Shoes"
      subtitle="Track mileage, get replacement alerts"
    >
      <ShoesManager />
    </AccordionSection>
  );
}
