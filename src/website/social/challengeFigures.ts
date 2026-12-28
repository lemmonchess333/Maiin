/**
 * The challenges the Social page shows, each with what earns its medals:
 * a copy of the server's catalogue (`functions/lib/challengeDefs.js`),
 * held to it by `social/__tests__`.
 */
export const ACTIVE_DAYS = { bronze: 8, silver: 12, gold: 20 } as const;

export const OTHERS = [
  {
    art: "weekly-warrior-bronze",
    name: "Weekly Warrior",
    tier: "Bronze",
    goal: "2 sessions in a week",
    figure: 2,
  },
  {
    art: "monthly-mileage-gold",
    name: "Mileage",
    tier: "Gold",
    goal: "50 km in a month",
    figure: 50,
  },
  {
    art: "strength-builder-silver",
    name: "Strength Builder",
    tier: "Silver",
    goal: "15,000 kg lifted in a month",
    figure: 15_000,
  },
  {
    art: "training-minutes-silver",
    name: "Training Minutes",
    tier: "Silver",
    goal: "300 min in a month",
    figure: 300,
  },
  {
    art: "fastest-5k-gold",
    name: "Fastest 5K",
    tier: "Gold",
    goal: "5 km in 25:00 or faster",
    figure: 25 * 60,
  },
] as const;
