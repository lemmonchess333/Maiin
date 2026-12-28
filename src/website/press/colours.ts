/** The brand's three, and the step each takes on a dark ground: the app's
 *  own tokens (`src/index.css`), held to them by `pressColours.test.ts`. */
export const COLOURS = [
  {
    name: "Purple",
    use: "Lifting and the brand",
    token: "--lifting",
    light: "#6F61EF",
    dark: "#7C72E9",
  },
  {
    name: "Coral",
    use: "Running",
    token: "--running",
    light: "#E43F66",
    dark: "#D4637A",
  },
  {
    name: "Orange",
    use: "Food",
    token: "--nutrition",
    light: "#D95300",
    dark: "#DA884E",
  },
] as const;
