import { describe, expect, it } from "vitest";
import { buildPersonalCoachReport, formatBudgetReviewMarkdown, reviewDateForMonth } from "./budget-coach";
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
    const facts = Object.fromEntries(report.facts.map(({ id, value }) => [id, value]));
    const dashboard = buildBudgetProgress(state.transactions, state.budgets, "2026-12", ["TC"])[0];
    expect(facts).toMatchObject({
      spent: dashboard.spent, remaining: dashboard.remaining, used: dashboard.percentUsed,
      current_to_date: 35000, previous_to_date: 20000, days: 21, weekly: 16666,
    });
    expect(JSON.stringify(report)).not.toContain("Private merchant");
    expect(JSON.stringify(buildPersonalCoachReport(state, "2026-12-10", ["TC"], true))).toContain("Private merchant");
  });

  it("covers zero spending, overspending, and the final day of a month", () => {
    expect(buildPersonalCoachReport(createEmptyState(), "2026-12-31", [])).toBeNull();
    const empty = buildPersonalCoachReport({ ...state, transactions: [] }, "2026-12-31", []);
    expect(empty?.facts).toContainEqual(expect.objectContaining({ id: "spent", value: 0 }));
    expect(empty?.facts.some(({ id }) => id === "weekly")).toBe(false);
    const over = buildPersonalCoachReport({ ...state, transactions: [expense("over", "2026-12-01", 125000)] }, "2026-12-10", []);
    expect(over?.facts).toContainEqual(expect.objectContaining({ id: "weekly", value: 0 }));
  });

  it("uses today's date for the current month and the last day for closed months", () => {
    expect(reviewDateForMonth("2024-03", "2024-03-10")).toBe("2024-03-10");
    expect(reviewDateForMonth("2024-02", "2024-03-10")).toBe("2024-02-29");
    expect(reviewDateForMonth("2024-04", "2024-03-10")).toBeNull();
  });

  it("exports the budget and review prompt without transaction descriptions unless selected", () => {
    const exportFor = (includeDescriptions: boolean) => formatBudgetReviewMarkdown(
      buildPersonalCoachReport(state, "2026-12-10", ["TC"], includeDescriptions)!,
    );
    const summary = exportFor(false);
    expect(summary).toContain("Personal budget review · 2026-12");
    expect(summary).toMatch(/Personal monthly limit .*100\.000 COP/);
    expect(summary).toContain("## Same point last month");
    expect(summary).toContain("## Review request");
    expect(summary).not.toContain("Private merchant");
    expect(exportFor(true)).toContain("Private merchant");
  });
});
