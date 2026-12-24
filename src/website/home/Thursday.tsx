import DayChapter, { DayName } from "@/website/home/DayChapter";

/** Thursday: nothing, on purpose. */
export default function Thursday() {
  return (
    <DayChapter day="thu" word="Thursday" className="site-white">
      <div className="site-container">
        <DayName word="Thursday" tone="rest" />
        <p className="site-lede mx-auto mt-8 max-w-[24em] text-center text-muted-foreground md:mt-12">
          <b className="font-semibold text-foreground">Nothing today.</b> It’s
          in the plan, so it counts: a planned rest day keeps your streak.
        </p>
      </div>
    </DayChapter>
  );
}
