import { budgetExpenseKey, buildBudgetProgress, transactionDateParts } from "./finance";
import { normalizeLabel } from "./format";
import type { FinanceState } from "./types";

type Spend = { amount: number; count: number };
type BudgetExpense = { date: string; amount: number; group: "Card expenses" | "Other Personal expenses" };
const decimal = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 2 });
const cop = (amount: number) => `${decimal.format(amount)} COP`;

function summarize(expenses: BudgetExpense[]): Spend {
  return { amount: expenses.reduce((sum, expense) => sum + expense.amount, 0), count: expenses.length };
}

export function buildPersonalCoachReport(state: FinanceState, asOf: string, cardCategories: string[]) {
  const date = transactionDateParts(asOf);
  if (!date) return null;
  const { year, month: monthNumber, day } = date;
  const month = asOf.slice(0, 7);
  const personal = buildBudgetProgress(state.transactions, state.budgets, month, cardCategories)
    .find(({ budget }) => normalizeLabel(budget.category).toLowerCase() === "personal");
  if (!personal) return null;

  const limit = personal.budget.monthlyLimit;
  const daysLeft = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() - day;
  const priorMonth = new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7);
  const comparableDay = String(Math.min(day, new Date(Date.UTC(year, monthNumber - 1, 0)).getUTCDate())).padStart(2, "0");
  const currentCutoff = `${month}-${comparableDay}`;
  const priorCutoff = `${priorMonth}-${comparableDay}`;
  const cardKeys = new Set(cardCategories.map((category) => normalizeLabel(category).toLowerCase()).filter(Boolean));
  const recorded: BudgetExpense[] = [];
  const later: BudgetExpense[] = [];
  const prior: BudgetExpense[] = [];
  let hasPriorRecords = false;
  for (const transaction of state.transactions) {
    const parts = transactionDateParts(transaction.fecha);
    if (!parts) continue;
    const transactionMonth = `${parts.year}-${String(parts.month).padStart(2, "0")}`;
    const transactionDate = `${transactionMonth}-${String(parts.day).padStart(2, "0")}`;
    const isComparablePrior = transactionMonth === priorMonth && transactionDate <= priorCutoff;
    if (isComparablePrior) hasPriorRecords = true;
    if (transactionMonth !== month && !isComparablePrior) continue;
    if (budgetExpenseKey(transaction, cardKeys) !== "personal") continue;
    const isCard = !!transaction.creditCardDebtId || cardKeys.has(normalizeLabel(transaction.categoria).toLowerCase());
    const expense: BudgetExpense = {
      date: transactionDate,
      amount: transaction.monto,
      group: isCard ? "Card expenses" : "Other Personal expenses",
    };
    if (isComparablePrior) prior.push(expense);
    else if (transactionDate <= asOf) recorded.push(expense);
    else later.push(expense);
  }

  const toDate = summarize(recorded);
  const available = Math.max(0, personal.remaining);
  const periodDays = Math.min(7, daysLeft);
  const groups = (["Card expenses", "Other Personal expenses"] as const).map((group) => ({
    label: group,
    ...summarize(recorded.filter((expense) => expense.group === group)),
  })).sort((a, b) => b.amount - a.amount);
  return {
    month, asOf, limit, daysLeft, toDate,
    remainingToDate: limit - toDate.amount,
    futureDated: summarize(later),
    dashboardSpent: personal.spent,
    remainingAfterFuture: personal.remaining,
    dailyRoom: daysLeft > 0 ? Math.floor(available / daysLeft) : null,
    shortTermRoom: daysLeft > 0 ? { days: periodDays, amount: Math.floor(available * periodDays / daysLeft) } : null,
    pendingCount: state.notificationReviews.length,
    comparison: hasPriorRecords ? {
      currentCutoff, priorCutoff,
      current: summarize(recorded.filter((expense) => expense.date <= currentCutoff)),
      prior: summarize(prior),
    } : null,
    groups,
    largestExpenses: recorded.sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date)).slice(0, 5),
  };
}

export function formatBudgetReviewMarkdown(report: NonNullable<ReturnType<typeof buildPersonalCoachReport>>) {
  const { comparison, dailyRoom, shortTermRoom, toDate, futureDated } = report;
  const lines = [
    `# PACO Money · Personal budget review · ${report.month}`,
    "",
    `Snapshot through ${report.asOf} (inclusive, device-local date). All amounts are in COP.`,
    "The scope is expense records counted toward the configured Personal budget, including card expenses assigned to Personal. Transfers recorded as Personal expenses count toward this budget. Pending notifications are excluded from spending totals.",
    "",
    "## Budget and recorded spending",
    "",
    `- Monthly Personal budget limit — ${cop(report.limit)}`,
    `- Spending through the snapshot date — ${cop(toDate.amount)} across ${toDate.count} expense records`,
    `- Budget used through the snapshot date — ${decimal.format(toDate.amount / report.limit * 100)}%`,
    `- Budget remaining from recorded spending to date — ${cop(report.remainingToDate)}`,
    `- Later-dated expenses already recorded for this month — ${cop(futureDated.amount)} (record count: ${futureDated.count})`,
    `- Full-month expense total shown in PACO (includes later-dated records) — ${cop(report.dashboardSpent)}`,
    `- Budget remaining after those later-dated records — ${cop(report.remainingAfterFuture)}`,
    `- Days left in the month after the snapshot date — ${report.daysLeft}`,
    `- Bank notifications awaiting review across all categories — ${report.pendingCount}`,
  ];
  if (dailyRoom !== null && shortTermRoom) lines.push(
    `- Average additional room per remaining day — ${cop(dailyRoom)}`,
    `- Additional room over the next ${shortTermRoom.days} day(s), prorated across the rest of the month — ${cop(shortTermRoom.amount)}`,
  );
  lines.push("", "## Comparable dates last month", "");
  if (comparison) lines.push(
    `- This month through ${comparison.currentCutoff} — ${cop(comparison.current.amount)} across ${comparison.current.count} Personal expense records`,
    `- Prior month through ${comparison.priorCutoff} — ${cop(comparison.prior.amount)} across ${comparison.prior.count} Personal expense records`,
    `- Change in Personal spending (this month minus prior month) — ${cop(comparison.current.amount - comparison.prior.amount)}`,
  );
  else lines.push("The ledger has no records in the comparable prior-month period. A spending change cannot be calculated from the available data.");

  lines.push("", "## Spending groups through the snapshot date", "");
  for (const group of report.groups) {
    lines.push(`- ${group.label} — ${cop(group.amount)} across ${group.count} expense records`);
  }
  if (report.largestExpenses.length) {
    lines.push("", "## Largest recorded Personal expenses through the snapshot date", "");
    for (const expense of report.largestExpenses) lines.push(`- ${expense.date} · ${expense.group} · ${cop(expense.amount)}`);
  }
  lines.push("", "## Review request", "",
    "Use the figures above to identify up to three supported spending drivers and give up to three specific adjustments in COP. Use the dated comparison when available. Base recommendations on the room left after later-dated records, and treat the daily and short-term amounts as planning guides. Flag pending or missing data. Do not infer merchants, purchase purpose, or which expenses are discretionary from dates and amounts alone.", "");
  return lines.join("\n");
}
