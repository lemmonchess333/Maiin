/** The brand's three, on light and on dark alike: the app's own tokens
 *  (`src/index.css`), held to them by `pressColours.test.ts`. */
export const COLOURS = [
  {
    name: "Purple",
    use: "Lifting and the brand",
    token: "--lifting",
    hex: "#7C72E9",
  },
  {
    name: "Coral",
    use: "Running",
    token: "--running",
    hex: "#D4637A",
  },
  {
    name: "Orange",
    use: "Food",
    token: "--nutrition",
    hex: "#DA884E",
  },
] as const;
