import { describe, expect, it } from "vitest";
import { buildPersonalCoachReport, formatBudgetReviewMarkdown } from "./budget-coach";
import { buildBudgetProgress, createEmptyState } from "./finance";
import type { Transaction } from "./types";

function expense(id: string, fecha: string, monto: number, categoria = "Personal", subcategoria = ""): Transaction {
  return { id, fecha, monto, categoria, subcategoria, descripcion: "Private merchant", gastoIngresoAhorro: "Gasto" };
}

const state = {
  ...createEmptyState(),
  budgets: [{ id: "1", category: "Personal", monthlyLimit: 100000 }],
  transactions: [
    expense("a", "2026-11-09", 20000),
    expense("b", "2026-11-11", 99000),
    expense("c", "2026-12-03", 25000, "TC", "Personal"),
    expense("d", "2026-12-06", 10000),
    expense("e", "2026-12-20", 15000),
    expense("f", "2026-12-04", 40000, "TC", "Transporte"),
  ],
};

describe("Personal Budget Coach", () => {
  it("matches the dashboard while comparing spending through the same day", () => {
    const report = buildPersonalCoachReport(state, "2026-12-10", ["TC"])!;
    const dashboard = buildBudgetProgress(state.transactions, state.budgets, "2026-12", ["TC"])[0];
    expect(report).toMatchObject({
      dashboardSpent: dashboard.spent, remainingAfterFuture: dashboard.remaining,
      toDate: { amount: 35000, count: 2 }, remainingToDate: 65000,
      futureDated: { amount: 15000, count: 1 }, daysLeft: 21, dailyRoom: 2380,
      shortTermRoom: { days: 7, amount: 16666 },
      comparison: { currentCutoff: "2026-12-10", priorCutoff: "2026-11-10", current: { amount: 35000 }, prior: { amount: 20000 } },
      groups: [{ label: "Card expenses", amount: 25000, count: 1 }, { label: "Other Personal expenses", amount: 10000, count: 1 }],
    });
    expect(report.largestExpenses.map(({ amount }) => amount)).toEqual([25000, 10000]);
  });

  it("covers zero spending, overspending, and the final day of a month", () => {
    expect(buildPersonalCoachReport(createEmptyState(), "2026-12-31", [])).toBeNull();
    const empty = buildPersonalCoachReport({ ...state, transactions: [] }, "2026-12-31", []);
    expect(empty).toMatchObject({ toDate: { amount: 0, count: 0 }, comparison: null, dailyRoom: null, shortTermRoom: null });
    const over = buildPersonalCoachReport({ ...state, transactions: [expense("over", "2026-12-01", 125000)] }, "2026-12-10", []);
    expect(over).toMatchObject({ remainingToDate: -25000, dailyRoom: 0, shortTermRoom: { amount: 0 } });
  });

  it("compares an equal number of days when last month was shorter", () => {
    const report = buildPersonalCoachReport({ ...state, transactions: [
      expense("a", "2024-02-29", 20000), expense("b", "2024-03-29", 30000), expense("c", "2024-03-31", 40000),
    ] }, "2024-03-31", [])!;
    expect(report.toDate.amount).toBe(70000);
    expect(report.comparison).toMatchObject({
      currentCutoff: "2024-03-29", priorCutoff: "2024-02-29", current: { amount: 30000 }, prior: { amount: 20000 },
    });
  });

  it("exports precise amounts, scoped expenses and a review prompt without transaction descriptions", () => {
    const summary = formatBudgetReviewMarkdown(buildPersonalCoachReport(state, "2026-12-10", ["TC"])!);
    expect(summary).toContain("Personal budget review · 2026-12");
    expect(summary).toContain("Monthly Personal budget limit — 100000 COP");
    expect(summary).toContain("Later-dated expenses already recorded for this month — 15000 COP (record count: 1)");
    expect(summary).toContain("Prior month through 2026-11-10 — 20000 COP");
    expect(summary).toContain("## Review request");
    expect(summary).not.toContain("Private merchant");
    expect(summary).not.toContain("2026-12-20");
  });
});
