/** What the scanner said about this photo. Where the photo came from and
 *  where these numbers must come from: src/assets/pro-demo/README.md. */
export const SCAN_DEMO_RESULT = {
  title: "Rigatoni with prawns",
  calories: 720,
  protein: 32,
  carbs: 95,
  fat: 24,
  meal: "Dinner",
  items: [
    { name: "Rigatoni", portion: "220 g", calories: 400 },
    { name: "Tomato cream sauce", portion: "120 g", calories: 210 },
    { name: "Prawns", portion: "100 g", calories: 110 },
  ],
} as const;
