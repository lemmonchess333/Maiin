import firstLift from "@/assets/review/first-lift.svg";
import "./firstLiftAward.css";

/** Only the acknowledged finish plays the light across the enamel.
 * Yesterday’s Home reminder reuses the same engraving, at rest. */
export default function FirstLiftMedal({
  celebrate = false,
}: {
  celebrate?: boolean;
}) {
  return (
    <span
      className={celebrate ? "first-lift-award" : "block size-[72px]"}
      aria-hidden="true"
    >
      <img alt="" src={firstLift} className="size-full" draggable={false} />
    </span>
  );
}
