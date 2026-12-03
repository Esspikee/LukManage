import { describe, expect, it } from "vitest";
import { parseFinanceBackup } from "./backup";
import { createEmptyState, createSampleState } from "./finance";

describe("parseFinanceBackup", () => {
  it("round-trips an exported finance state", () => {
    const state = { ...createSampleState(), processedNotificationIds: [] };
    const payload = JSON.stringify({ version: 1, exportedAt: "2026-12-02T12:00:00Z", state });

    expect(parseFinanceBackup(JSON.parse(payload))).toEqual(state);
  });

  it("accepts legacy backup collections and an intentionally empty full backup", () => {
    expect(parseFinanceBackup({ transactions: [], savingsAccounts: [], debts: [] })).toEqual(createEmptyState());
    expect(parseFinanceBackup({ state: createEmptyState() })).toEqual(createEmptyState());
  });

  it("rejects unrelated JSON, partial collections, and malformed finance rows", () => {
    expect(parseFinanceBackup({ unrelated: [] })).toBeNull();
    expect(parseFinanceBackup({ state: { transactions: [] } })).toBeNull();
    expect(parseFinanceBackup({ state: { ...createEmptyState(), transactions: [null] } })).toBeNull();
    expect(parseFinanceBackup({ state: { ...createEmptyState(), budgets: "invalid" } })).toBeNull();
  });
});
