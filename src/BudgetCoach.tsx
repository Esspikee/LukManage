import { useEffect, useMemo, useRef, useState } from "react";
import { buildPersonalCoachReport, type CoachAdvice, type CoachFact } from "./budget-coach";
import { formatCurrency } from "./format";
import type { FinanceState } from "./types";

type CoachResult = CoachAdvice & { simulated: boolean };

function factValue(fact: CoachFact) {
  if (fact.unit === "COP") return formatCurrency(fact.value);
  return fact.unit === "percent" ? `${fact.value}%` : String(fact.value);
}

function coachUrl(value: string) {
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1", "10.0.2.2", "[::1]"].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Use an HTTPS coach endpoint.");
  }
  if (url.pathname !== "/coach" || url.search || url.hash) throw new Error("Use a coach URL ending in /coach.");
  return url;
}

async function waitForCoach(endpoint: URL, signal: AbortSignal, onWaking: () => void) {
  const health = new URL("/health", endpoint);
  const deadline = Date.now() + 75000;
  do {
    try {
      const response = await fetch(health, { signal, redirect: "error", cache: "no-store" });
      if (response.ok && (await response.json()).ready === true) return;
    } catch (error) {
      if (signal.aborted) throw error;
    }
    onWaking();
    if (Date.now() < deadline) await new Promise((resolve) => window.setTimeout(resolve, 3000));
  } while (Date.now() < deadline && !signal.aborted);
  throw new Error("Couldn’t reach the coach. Check the endpoint or try again shortly.");
}

export function BudgetCoach({ state, day, cardCategories }: { state: FinanceState; day: string; cardCategories: string[] }) {
  const [open, setOpen] = useState(false);
  const [includeMerchants, setIncludeMerchants] = useState(false);
  const [endpoint, setEndpoint] = useState(import.meta.env.VITE_BUDGET_COACH_URL || "");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<{ key: string; advice: CoachResult } | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const report = useMemo(() => buildPersonalCoachReport(state, day, cardCategories, includeMerchants), [state, day, cardCategories, includeMerchants]);
  const snapshot = report ? JSON.stringify(report) : "";
  const advice = result?.key === snapshot ? result.advice : null;

  useEffect(() => () => inFlight.current?.abort(), []);

  async function requestAdvice() {
    if (!report || inFlight.current) return;
    if (!navigator.onLine) {
      setStatus("You’re offline. Your budget summary is still available below.");
      return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    setStatus("");
    setBusy(true);
    const timer = window.setTimeout(() => controller.abort(), 105000);
    try {
      const url = coachUrl(endpoint);
      await waitForCoach(url, controller.signal, () => setStatus("Starting the coach server…"));
      setStatus("");
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token.trim()}` },
        body: snapshot,
        signal: controller.signal,
        redirect: "error",
      });
      if (response.status === 401) throw new Error("The coach access code is incorrect.");
      if (response.status === 429) throw new Error("The coach request limit was reached. Try again later.");
      if (!response.ok) throw new Error("The coach couldn’t get advice. Try again in a moment.");
      const next = await response.json() as CoachResult;
      if (!Array.isArray(next.findings) || !Array.isArray(next.actions)) throw new Error("The coach returned an unreadable response.");
      setResult({ key: snapshot, advice: next });
    } catch (error) {
      setStatus(controller.signal.aborted ? "The coach took too long. Try again." : error instanceof Error ? error.message : "Could not reach the coach.");
    } finally {
      window.clearTimeout(timer);
      inFlight.current = null;
      setBusy(false);
    }
  }

  return (
    <section className="panel action-panel budget-coach">
      <div className="panel-title"><h3>Personal Budget Coach</h3></div>
      {!open ? <button className="secondary-button" onClick={() => setOpen(true)} type="button">Open coach</button> : !report ? (
        <p className="panel-copy">Set a monthly budget named Personal to start a review.</p>
      ) : (
        <>
          <p className="panel-copy">Review for {report.month} · snapshot dated {report.asOf}</p>
          <dl className="coach-facts">
            {report.facts.map((fact) => <div key={fact.id}><dt>{fact.label}</dt><dd>{factValue(fact)}</dd></div>)}
          </dl>
          {report.facts.find(({ id }) => id === "spent")?.value === 0 ? <p className="panel-copy">No Personal spending is recorded for this month.</p> : null}
          <label className="checkbox-label">
            <input checked={includeMerchants} onChange={(event) => setIncludeMerchants(event.currentTarget.checked)} type="checkbox" />
            Include up to five transaction descriptions in the summary
          </label>
          <details open={!endpoint ? true : undefined}>
            <summary>Coach connection</summary>
            <label>Coach endpoint<input value={endpoint} onChange={(event) => setEndpoint(event.currentTarget.value)} inputMode="url" placeholder="https://example.com/coach" /></label>
            <label>Coach access code<input value={token} onChange={(event) => setToken(event.currentTarget.value)} autoComplete="off" type="password" /></label>
          </details>
          <p className="panel-copy">Get recommendations sends the summary shown above to your coach server.</p>
          <button className="primary-button" disabled={busy || !endpoint.trim() || !token.trim()} onClick={() => void requestAdvice()} type="button">
            {busy ? "Getting recommendations…" : "Get recommendations"}
          </button>
          {status ? <p className="panel-copy" role={busy ? "status" : "alert"}>{status}</p> : null}
          {result && !advice ? <p className="panel-copy">Your summary changed. Request new recommendations for this snapshot.</p> : null}
          {advice ? (
            <div className="stack" aria-live="polite">
              <h4>{advice.simulated ? "Sample recommendations" : "Luna’s recommendations"}</h4>
              {([["Findings", advice.findings], ["Actions", advice.actions]] as const).map(([title, items]) => (
                <section key={title}>
                  <h5>{title}</h5>
                  <ul>{items.map(({ text, factIds }, index) => (
                    <li key={index}>{text}<small>{factIds.map((id) => {
                      const fact = report.facts.find((item) => item.id === id);
                      return fact ? `${fact.label} · ${factValue(fact)}` : "";
                    }).filter(Boolean).join(" / ")}</small></li>
                  ))}</ul>
                </section>
              ))}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
