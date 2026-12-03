import { useMemo, useState } from "react";
import { saveAndroidMarkdown } from "./backup";
import { buildPersonalCoachReport, formatBudgetReviewMarkdown, formatCoachFact, reviewDateForMonth } from "./budget-coach";
import type { FinanceState } from "./types";

export function BudgetCoach({ state, day, cardCategories, downloadFile }: {
  state: FinanceState;
  day: string;
  cardCategories: string[];
  downloadFile: (filename: string, contents: string, type: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [includeDescriptions, setIncludeDescriptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const currentMonth = day.slice(0, 7);
  const month = selectedMonth ?? currentMonth;
  const asOf = reviewDateForMonth(month, day);
  const report = useMemo(() => asOf ? buildPersonalCoachReport(state, asOf, cardCategories, includeDescriptions) : null,
    [state, asOf, cardCategories, includeDescriptions]);

  async function downloadReport() {
    if (!report || saving) return;
    setStatus("");
    setSaving(true);
    try {
      const filename = `paco-money-budget-review-${report.month}.md`;
      const markdown = formatBudgetReviewMarkdown(report);
      const nativeSave = saveAndroidMarkdown(filename, markdown);
      if (nativeSave && !(await nativeSave).saved) {
        setStatus("Report save canceled.");
        return;
      }
      if (!nativeSave) downloadFile(filename, markdown, "text/markdown;charset=utf-8");
      setStatus("Report downloaded. Attach it in ChatGPT to review your budget.");
    } catch {
      setStatus("The report could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel action-panel budget-coach">
      <div className="panel-title"><h3>Personal Budget Review</h3></div>
      {!open ? <button className="secondary-button" onClick={() => setOpen(true)} type="button">Open review</button> : (
        <>
          <label>Review month<input type="month" value={month} max={currentMonth} disabled={saving}
            onChange={(event) => { setSelectedMonth(event.currentTarget.value); setStatus(""); }} /></label>
          {!report ? <p className="panel-copy">{asOf ? "Set up a budget named Personal to create a review." : "Choose the current month or an earlier month."}</p> : (
            <>
              <label className="checkbox-label">
                <input type="checkbox" checked={includeDescriptions} disabled={saving}
                  onChange={(event) => { setIncludeDescriptions(event.currentTarget.checked); setStatus(""); }} />
                Include up to five transaction descriptions
              </label>
              <dl className="coach-facts">
                {report.facts.map((fact) => <div key={fact.id}><dt>{fact.label}</dt><dd>{formatCoachFact(fact)}</dd></div>)}
              </dl>
              <button className="primary-button" disabled={saving} onClick={() => void downloadReport()} type="button">
                {saving ? "Saving report…" : "Download Markdown report"}
              </button>
            </>
          )}
          {status ? <p className="panel-copy" role="status">{status}</p> : null}
        </>
      )}
    </section>
  );
}
