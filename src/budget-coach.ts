import { budgetExpenseKey, buildBudgetProgress, transactionDateParts } from "./finance";
import { normalizeLabel } from "./format";
import type { FinanceState } from "./types";

export type CoachFact = {
  id: string;
  label: string;
  value: number;
  unit: "COP" | "percent" | "count" | "days";
};

export type CoachReport = {
  month: string;
  asOf: string;
  facts: CoachFact[];
};

export type CoachAdvice = {
  findings: Array<{ text: string; factIds: string[] }>;
  actions: Array<{ text: string; factIds: string[] }>;
};

export function buildPersonalCoachReport(state: FinanceState, asOf: string, cardCategories: string[], includeMerchants = false): CoachReport | null {
  const date = transactionDateParts(asOf);
  if (!date) return null;
  const { year, month: monthNumber, day } = date;
  const month = asOf.slice(0, 7);
  const personal = buildBudgetProgress(state.transactions, state.budgets, month, cardCategories)
    .find(({ budget }) => normalizeLabel(budget.category).toLowerCase() === "personal");
  if (!personal) return null;
  const daysRemaining = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() - day;
  const facts: CoachFact[] = [
    { id: "limit", label: "Personal monthly limit", value: personal.budget.monthlyLimit, unit: "COP" },
    { id: "spent", label: "Personal spending recorded for this month", value: personal.spent, unit: "COP" },
    { id: "remaining", label: "Personal budget remaining", value: personal.remaining, unit: "COP" },
    { id: "used", label: "Budget used", value: personal.percentUsed, unit: "percent" },
    { id: "days", label: "Days left after today", value: daysRemaining, unit: "days" },
    { id: "pending", label: "Notifications awaiting review across all categories", value: state.notificationReviews.length, unit: "count" },
  ];
  if (daysRemaining > 0) {
    facts.push({
      id: "weekly",
      label: "Spending room over the next seven days, or until month-end if sooner",
      value: Math.floor(Math.max(0, personal.remaining) * Math.min(7, daysRemaining) / daysRemaining),
      unit: "COP",
    });
  }

  const cardKeys = new Set(cardCategories.map((category) => normalizeLabel(category).toLowerCase()).filter(Boolean));
  const previous = new Date(Date.UTC(year, monthNumber - 2, 1));
  const previousDay = Math.min(day, new Date(Date.UTC(year, monthNumber - 1, 0)).getUTCDate());
  const groups = new Map<string, number>();
  const merchants = new Map<string, { total: number; count: number }>();
  let currentToDate = 0;
  let previousToDate = 0;
  let hasPreviousRecords = false;
  for (const transaction of state.transactions) {
    const txDate = transactionDateParts(transaction.fecha);
    if (!txDate) continue;
    const isPersonal = budgetExpenseKey(transaction, cardKeys) === "personal";
    if (txDate.year === previous.getUTCFullYear() && txDate.month === previous.getUTCMonth() + 1 && txDate.day <= previousDay) {
      hasPreviousRecords = true;
      if (isPersonal) previousToDate += transaction.monto;
    }
    if (!isPersonal || txDate.year !== year || txDate.month !== monthNumber) continue;
    if (txDate.day <= day) currentToDate += transaction.monto;
    // Share only broad, fixed group names by default. Custom labels may contain private text.
    const group = cardKeys.has(normalizeLabel(transaction.categoria).toLowerCase()) ? "Card purchases" : "Other Personal expenses";
    groups.set(group, (groups.get(group) ?? 0) + transaction.monto);
    if (includeMerchants) {
      const merchant = normalizeLabel(transaction.descripcion).slice(0, 60);
      if (!merchant) continue;
      const existing = merchants.get(merchant) ?? { total: 0, count: 0 };
      merchants.set(merchant, { total: existing.total + transaction.monto, count: existing.count + 1 });
    }
  }
  if (hasPreviousRecords) {
    facts.push(
      { id: "current_to_date", label: "Personal spending through today", value: currentToDate, unit: "COP" },
      { id: "previous_to_date", label: "Personal spending through the comparable day last month", value: previousToDate, unit: "COP" },
      { id: "change_to_date", label: "Change in Personal spending through the comparable day", value: currentToDate - previousToDate, unit: "COP" },
    );
  }
  [...groups].sort((a, b) => b[1] - a[1]).forEach(([label, value], index) => {
    facts.push({ id: `group_${index}`, label, value, unit: "COP" });
  });
  [...merchants].sort((a, b) => b[1].total - a[1].total).slice(0, 5).forEach(([name, { total, count }], index) => {
    facts.push(
      { id: `merchant_${index}`, label: `Description “${name}” total`, value: total, unit: "COP" },
      { id: `merchant_count_${index}`, label: `Description “${name}” occurrences`, value: count, unit: "count" },
    );
  });
  return { month, asOf, facts };
}
