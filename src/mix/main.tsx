import { createRoot } from "react-dom/client";
import "../styles/barlow.css";
import "../index.css";
import "../styles/archivo-cover.css";
import { MemoryRouter } from "react-router-dom";
import HealthConsentGate from "@/components/healthConsent/HealthConsentGate";
import * as A from "./a";
import * as B from "./c";
import * as C from "./h";
import * as F from "./f";
import * as L from "./l";
import * as W from "./w";
import * as Y from "./y";
import * as G from "./g";
import * as Q from "./q";
import * as K from "./k";
import * as N from "./n";
import * as P from "./p";
import * as V from "./v";
import * as Inbox from "./i";
import * as O from "./o";
import * as Z from "./z";
import * as U from "./u";
import * as X from "./x";
import * as E from "./e";
import * as Rm from "./r";
import * as Tm from "./t";
import * as Jm from "./j";
import * as Dp from "./d";
import { SnowMap, SnowShare, SnowZone } from "./now";
const q = new URLSearchParams(location.search);
document.documentElement.classList.toggle("dark", q.get("t") !== "light");
if (q.get("z")) document.documentElement.style.fontSize = `${Number(q.get("z")) * 100}%`;
const all = { ...A, ...B, ...C, ...F, ...L, ...W, ...Y, ...G, ...Q, ...K, ...N, ...P, ...V, ...Inbox, ...O, ...Z, ...U, ...X, ...E, ...Rm, ...Tm, ...Jm, ...Dp, SnowShare, SnowMap, SnowZone } as unknown as Record<string, () => React.ReactNode>;
const Any = HealthConsentGate as unknown as (p: Record<string, unknown>) => React.ReactNode;
all.S0 = () => (
  <MemoryRouter>
    <Any view="asking" initialView="asking" onAgreed={async () => true} onSignOut={() => {}} onDeleteAccount={() => {}} />
  </MemoryRouter>
);
const S = all[`S${q.get("s")}`];
createRoot(document.getElementById("root")!).render(<div id="phone" style={{ width: Number(q.get("w")) || 393 }}>{S ? <S /> : null}</div>);
