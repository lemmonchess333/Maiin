import Swap from "@/website/pro/Swap";
import { READINESS_READ, READINESS_SAID } from "@/website/pro/readinessExample";

/** One morning, read from training alone and with the night before it. */
export default function ReadinessTile() {
  return (
    <div className="pro-ready">
      <Swap
        free={<Said {...READINESS_SAID.free} />}
        pro={<Said {...READINESS_SAID.pro} />}
      />
      <dl>
        {READINESS_READ.map((row) => (
          <div key={row.what}>
            <dt>{row.what}</dt>
            <dd>
              {"pro" in row ? (
                <Swap
                  free={<span className="pro-part">Part of Pro</span>}
                  pro={row.is}
                />
              ) : (
                row.is
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Said({ word, line }: { word: string; line: string }) {
  return (
    <>
      <p className="pro-ready-word">{word}</p>
      <p className="text-muted-foreground">{line}</p>
    </>
  );
}
