import { useState } from "react";
import { saveAndroidMarkdown } from "./backup";
import { buildPersonalCoachReport, formatBudgetReviewMarkdown } from "./budget-coach";
import { todayIso } from "./format";
import type { FinanceState } from "./types";

export function BudgetCoach({ state, cardCategories, downloadFile }: {
  state: FinanceState;
  cardCategories: string[];
  downloadFile: (filename: string, contents: string, type: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  async function downloadReport() {
    if (saving) return;
    const report = buildPersonalCoachReport(state, todayIso(), cardCategories);
    if (!report) {
      setStatus("Set up a budget named Personal to download its report.");
      return;
    }
    setStatus("");
    setSaving(true);
    try {
      const filename = `paco-money-budget-review-${report.asOf}.md`;
      const markdown = formatBudgetReviewMarkdown(report);
      const nativeSave = saveAndroidMarkdown(filename, markdown);
      const saved = nativeSave ? await nativeSave : null;
      if (saved && !saved.saved) {
        setStatus("Report save canceled.");
        return;
      }
      if (!saved) downloadFile(filename, markdown, "text/markdown;charset=utf-8");
      setStatus(saved?.inDownloads ? "Report saved in Downloads." : "Report downloaded.");
    } catch {
      setStatus("The report could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel action-panel">
      <button className="primary-button" disabled={saving} onClick={() => void downloadReport()} type="button">
        {saving ? "Saving report…" : "Download Personal budget report (.md)"}
      </button>
      {status ? <p className="panel-copy" role="status">{status}</p> : null}
    </div>
  );
}
