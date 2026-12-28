import { useId } from "react";
import { sites, type Site } from "@/lib/bodyMeasurements";

// The original study 09 geometry is a fixed tape guide. Measurements change
// the labels only. Never infer a person's build from their weight or girths.
const layers = [
  [2, 20, 10],
  [20, 22, 11],
  [32, 44, 19],
  [43, 74, 29],
  [55, 82, 32],
  [69, 76, 33],
  [84, 68, 34],
  [100, 64, 31],
  [120, 56, 29],
  [140, 51, 28],
  [161, 50, 27],
  [178, 54, 30],
  [196, 60, 33],
  [216, 64, 34],
  [230, 63, 31],
  [256, 58, 30],
  [278, 57, 30],
];
function size(y: number, axis: 1 | 2) {
  const j = layers.findIndex((row) => row[0] >= y);
  if (j <= 0) return layers[j === 0 ? 0 : layers.length - 1][axis];
  const [a, b] = [layers[j - 1], layers[j]];
  return a[axis] + ((b[axis] - a[axis]) * (y - a[0])) / (b[0] - a[0]);
}

const round = (v: number) => Math.round(v * 10) / 10;
function point(y: number, t: number) {
  const x = size(y, 1) * Math.sin(t);
  const z = size(y, 2) * Math.cos(t);
  const highlight =
    y < 118
      ? 5 * Math.sin((Math.PI * Math.abs(x)) / 67) * Math.cos((y - 77) / 42)
      : 1.5 * Math.sin((y - 118) * 0.27);
  return [
    round(100 + x + z * 0.09),
    round(y + (z + highlight) * 0.31 + Math.sin(t) * 2),
  ];
}

function mesh() {
  const lines: string[] = [],
    glints: string[] = [];
  for (let j = 0; j <= 34; j++) {
    const points = [];
    for (let y = 2; y < 275; y += 6)
      points.push(point(y, (j / 34 - 0.5) * Math.PI));
    lines.push("M" + points.join(" "));
  }
  for (let y = 4; y <= 276; y += 4) {
    const points = [];
    for (let j = 0; j <= 36; j++) {
      const p = point(y, (j / 36 - 0.5) * Math.PI);
      points.push(p);
      if (y % 8 === 0 && j % 2 === 0) glints.push("M" + p.join(" ") + "h.01");
    }
    lines.push("M" + points.join(" "));
  }
  return { lines: lines.join(""), glints: glints.join("") };
}
const drawing = mesh();

export default function TapeFigure({ focus }: { focus?: Site }) {
  const id = useId();
  return (
    <svg
      className="mx-auto w-40 max-w-full h-[190px] @min-[15rem]:absolute @min-[15rem]:left-[1%] @min-[15rem]:top-0 @min-[15rem]:h-full @min-[15rem]:w-[47%] text-teal [mask-image:linear-gradient(transparent,currentColor_15%,currentColor_86%,transparent)]"
      viewBox="0 0 220 276"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id}>
          {[0, 0.17, 0.43, 0.68, 0.95].map((stop, i) => (
            <stop
              key={stop}
              offset={stop}
              stopColor="currentColor"
              stopOpacity={[0.66, 0.13, 0.34, 0.07, 0.56][i]}
            />
          ))}
        </linearGradient>
        <linearGradient id={id + "neck"} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".8" stopColor="currentColor" stopOpacity=".47" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M80 -8 C80 23 86 20 49 35 Q12 40 20 66 Q23 80 33 85 C43 112 56 149 47 177 Q31 216 39 245 L43 281 H157 L161 245 Q169 216 153 177 C144 149 157 112 167 85 Q177 80 180 66 Q188 40 151 35 C114 20 120 23 120 -8Z"
        fill={`url(#${id})`}
        opacity=".7"
      />
      <path
        d="M35 43 Q90 61 100 55 Q110 61 165 43 L149 80 Q108 109 100 86 Q92 109 51 80Z"
        fill={`url(#${id}neck)`}
        opacity=".65"
      />
      <g fill="none" stroke="currentColor">
        <path d={drawing.lines} strokeWidth=".65" opacity=".52" />
        <path
          d={drawing.glints}
          strokeLinecap="round"
          strokeWidth="1.08"
          opacity=".91"
        />
      </g>
      {[72, 151, 219].map((y, i) => {
        const r = size(y, 1) + 3;
        return (
          <g
            key={y}
            className="dark:text-foreground motion-safe:transition-opacity"
            style={{ filter: "drop-shadow(0 0 3px hsl(var(--teal)))" }}
            opacity={focus && sites[i] !== focus ? 0.38 : 1}
          >
            <ellipse
              cx="100"
              cy={y}
              rx={r}
              ry="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              opacity=".55"
              strokeDasharray="4 4"
            />
            <path
              d={`M${100 - r} ${y}a${r} 12 0 0 0 ${r * 2} 0`}
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            />
            <line
              x1={97 + r}
              y1={y + 3}
              x2="221"
              y2={y + 3}
              stroke="currentColor"
              strokeWidth="1.1"
            />
            <circle cx={97 + r} cy={y + 3} r="4.5" fill="currentColor" />
          </g>
        );
      })}
    </svg>
  );
}
