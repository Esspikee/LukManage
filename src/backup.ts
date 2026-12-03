import { Capacitor, registerPlugin } from "@capacitor/core";
import { coerceFinanceState, isRecord } from "./finance";

const backupFile = registerPlugin<{
  saveJson(options: { filename: string; contents: string }): Promise<{ saved: boolean }>;
  saveMarkdown(options: { filename: string; contents: string }): Promise<{ saved: boolean; inDownloads?: boolean }>;
}>("BackupFile");

export function saveAndroidBackup(filename: string, contents: string) {
  return Capacitor.getPlatform() === "android" ? backupFile.saveJson({ filename, contents }) : null;
}

export function saveAndroidMarkdown(filename: string, contents: string) {
  return Capacitor.getPlatform() === "android" ? backupFile.saveMarkdown({ filename, contents }) : null;
}

type RecordValidator = (value: unknown) => boolean;

function fields(strings: string[], numbers: string[] = [], booleans: string[] = []): RecordValidator {
  return (value) =>
    isRecord(value) &&
    strings.every((key) => typeof value[key] === "string") &&
    numbers.every((key) => typeof value[key] === "number" && Number.isFinite(value[key])) &&
    booleans.every((key) => typeof value[key] === "boolean");
}

const transactionFields = fields(["fecha", "gastoIngresoAhorro", "categoria", "subcategoria", "descripcion"], ["monto"]);
const paymentFields = fields(["id", "date"], ["amount"]);
const debtFields = fields(["id", "name", "dueDate", "notes"], ["currentBalance", "monthlyPayment"]);
const reviewFields = fields(["id", "kind", "nativeId", "notificationText", "notificationTitle", "receivedAt", "sourceApp"]);

const requiredCollections: Record<string, RecordValidator> = {
  transactions: (row) => isRecord(row) && typeof row.id === "string" && transactionFields(row) &&
    (row.bankBalanceImpact === undefined || fields(["accountId"], ["amount"])(row.bankBalanceImpact)),
  savingsAccounts: fields(["id", "bankName"], ["balance"]),
  debts: (row) => isRecord(row) && debtFields(row) &&
    (row.payments === undefined || validCollection(row.payments, paymentFields)),
};
const optionalCollections: Record<string, RecordValidator> = {
  budgets: fields(["id", "category"], ["monthlyLimit"]),
  categories: fields(["id", "name", "type", "color"]),
  recurringPayments: fields(["id", "name", "type", "category"], ["amount", "dueDay"], ["active"]),
  notificationReviews: (row) => isRecord(row) && reviewFields(row) && transactionFields(row.transaction),
  processedNotificationIds: (id) => typeof id === "string",
};

function validCollection(value: unknown, validate: RecordValidator) {
  return Array.isArray(value) && value.every(validate);
}

export function parseFinanceBackup(input: unknown) {
  if (!isRecord(input)) return null;
  const state = "state" in input ? input.state : input;
  if (!isRecord(state)) return null;
  if (!Object.entries(requiredCollections).every(([key, validate]) => validCollection(state[key], validate))) return null;
  if (!Object.entries(optionalCollections).every(([key, validate]) =>
    state[key] === undefined || validCollection(state[key], validate),
  )) return null;
  return coerceFinanceState(state);
}
