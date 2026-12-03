import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Circle,
  CreditCard,
  Download,
  Landmark,
  LayoutDashboard,
  Mic,
  Plus,
  ReceiptText,
  Scale,
  Sparkles,
  Smartphone,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, normalizeLabel, parseCsv, parseTransactionAmount, toCsv, toNumber, todayIso } from "./format";
import {
  createBudget,
  createDebt,
  createNotificationReview,
  createRecurringPayment,
  createSavingsAccount,
  createTransaction,
} from "./storage";
import { repository } from "./persistence";
import { BudgetCoach } from "./BudgetCoach";
import { parseFinanceBackup, saveAndroidBackup } from "./backup";
import type { Budget, Category, Debt, FinanceState, NotificationReview, RecurringPayment, SavingsAccount, Transaction, TransactionType } from "./types";
import {
  budgetKey,
  categoryKey,
  applyCreditCardPayment,
  applyDebtPayment,
  applyTransactionToDebts,
  buildBudgetProgress,
  buildCreditCardActivity,
  buildDebtOverview,
  buildForecast,
  buildHealthIssues,
  buildReport,
  buildReportComparison,
  clampDueDay,
  creditCardBalance,
  debtPayoffMonths,
  effectiveDebtBalance,
  isCreditCard,
  createEmptyState,
  createSampleState,
  debtKey,
  filterTransactions,
  importMessage,
  parseBudgetRow,
  parseCategoryRow,
  parseDebtRow,
  parseRecurringPaymentRow,
  parseSavingsRow,
  parseTransactionRow,
  periodMonthLength,
  previousReportMonth,
  postTransactionToBank,
  recurringPaymentKey,
  registerTransactionCategories,
  reportPeriods,
  reverseTransactionFromDebts,
  reverseTransactionFromSavingsAccounts,
  savingsKey,
  sortTransactions,
  transactionKey,
  transactionFromDebtPayment,
  transactionFromRecurringPayment,
  uniqueSorted,
} from "./finance";
import type { BudgetProgress, DebtOverview, ForecastData, HealthIssue, ReportComparison, ReportData, ReportPeriod } from "./finance";
import { parseVoiceTransaction, type VoiceTransactionDraft } from "./voice";
import { buildVoiceContext, startVoiceRecognition, type VoiceRecognitionSession } from "./voice-recognition";
import {
  acknowledgeCapturedNotifications,
  capturedNotifications,
  isNativeNotificationCaptureAvailable,
  notificationCaptureEnabled,
  openNotificationCaptureSettings,
  parseLuloNotification,
} from "./notifications";

type Section = "past" | "current" | "future" | "settings";
const transactionAmountError = "Enter a valid amount other than zero.";
type CurrentSub = "overview" | "transactions" | "budgets";
type SettingsSub = "savings" | "debts" | "backup" | "health" | "install";
type CsvKind = "transactions" | "savings" | "debts" | "recurring" | "budgets" | "categories";
type NavigateFn = (section: Section, sub?: CurrentSub | SettingsSub) => void;
type BackupMeta = {
  lastExportAt: string;
};
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const transactionTypes: TransactionType[] = ["Gasto", "Ingreso", "Ahorro"];
// New transactions are only income or expense; wallet moves are transfers we
// don't log. "Ahorro" stays in transactionTypes so historical rows still edit.
const transactionEntryTypes: TransactionType[] = ["Gasto", "Ingreso"];
// Golden chart family: gold anchor, then tonal steps + one neutral so
// multi-series charts stay readable without leaving the palette.
const chartColors = ["#FFC212", "#D99E0B", "#8C6A10", "#FFDD7A", "#9A9AA5", "#F0F0F3"];
const chartGold = "#FFC212";
const backupMetaKey = "lukmanage-backup-meta";

function loadBackupMeta(): BackupMeta {
  if (typeof window === "undefined") return { lastExportAt: "" };
  try {
    return { lastExportAt: JSON.parse(window.localStorage.getItem(backupMetaKey) || "{}").lastExportAt || "" };
  } catch {
    return { lastExportAt: "" };
  }
}

function saveBackupMeta(meta: BackupMeta) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(backupMetaKey, JSON.stringify(meta));
  } catch {
    // Backup metadata is helpful, not required for the finance records.
  }
}

function setFormFieldValue(form: HTMLFormElement, name: string, value: string | number) {
  const field = form.elements.namedItem(name);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
  field.value = String(value);
}

function focusFormField(form: HTMLFormElement, name: string, select = false) {
  const field = form.elements.namedItem(name);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
  field.focus();
  if (select && field instanceof HTMLInputElement) field.select();
}

function isAppStandalone() {
  if (typeof window === "undefined") return false;
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || navigatorWithStandalone.standalone === true;
}

export function App() {
  const [activeSection, setActiveSection] = useState<Section>("current");
  const [currentSub, setCurrentSub] = useState<CurrentSub>("overview");
  const [settingsSub, setSettingsSub] = useState<SettingsSub>("savings");
  const [importSummary, setImportSummary] = useState("");
  const [localDay, setLocalDay] = useState(() => todayIso());
  const [reportMonth, setReportMonth] = useState(() => todayIso().slice(0, 7));
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("month");
  const [state, setState] = useState<FinanceState>(() => createEmptyState());
  const [backupMeta, setBackupMeta] = useState<BackupMeta>(() => loadBackupMeta());
  const [loaded, setLoaded] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(() => isAppStandalone());
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [serviceWorkerReady, setServiceWorkerReady] = useState(false);
  const [notificationCaptureActive, setNotificationCaptureActive] = useState(false);
  const pendingNotificationAcks = useRef(new Set<string>());
  const currentMonth = localDay.slice(0, 7);

  useEffect(() => {
    let timer = 0;
    const refreshDay = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setLocalDay(todayIso(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refreshDay, midnight.getTime() - now.getTime());
    };
    refreshDay();
    window.addEventListener("focus", refreshDay);
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refreshDay);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);

  const navigate: NavigateFn = (section, sub) => {
    setActiveSection(section);
    if (section === "current" && sub) setCurrentSub(sub as CurrentSub);
    if (section === "settings" && sub) setSettingsSub(sub as SettingsSub);
  };

  useEffect(() => {
    let cancelled = false;
    repository
      .load()
      .then((persisted) => {
        if (!cancelled) setState(registerTransactionCategories(persisted));
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Don't persist until the initial load has populated state, or we'd
    // overwrite stored data with the empty bootstrap state.
    if (!loaded) return;
    const pending = pendingNotificationAcks.current;
    const persistedIds = pending.size
      ? (state.processedNotificationIds ?? []).filter((id) => pending.has(id))
      : [];
    void repository.save(state).then(async () => {
      const ready = persistedIds.filter((id) => pending.has(id));
      if (!ready.length) return;
      await acknowledgeCapturedNotifications(ready);
      ready.forEach((id) => pending.delete(id));
    }).catch(() => {
      console.error("Could not save app data or acknowledge Lulo notifications.");
    });
  }, [state, loaded]);

  useEffect(() => {
    if (!loaded) return;
    void refreshNotificationCapture();
  }, [loaded]);

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsStandalone(true);
      setInstallPrompt(null);
    };
    const syncOnlineStatus = () => setIsOnline(navigator.onLine);

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("online", syncOnlineStatus);
    window.addEventListener("offline", syncOnlineStatus);
    setIsStandalone(isAppStandalone());

    if ("serviceWorker" in navigator) {
      if (navigator.serviceWorker.controller) setServiceWorkerReady(true);
      void navigator.serviceWorker.ready.then(() => setServiceWorkerReady(true));
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("online", syncOnlineStatus);
      window.removeEventListener("offline", syncOnlineStatus);
    };
  }, []);

  const totals = useMemo(() => {
    const totalSavings = state.savingsAccounts.reduce((sum, account) => sum + account.balance, 0);
    const totalDebt = state.debts.reduce((sum, debt) => sum + effectiveDebtBalance(debt, state.transactions), 0);
    const totalIncome = state.transactions
      .filter((transaction) => transaction.gastoIngresoAhorro === "Ingreso")
      .reduce((sum, transaction) => sum + transaction.monto, 0);
    const totalExpenses = state.transactions
      .filter((transaction) => transaction.gastoIngresoAhorro === "Gasto")
      .reduce((sum, transaction) => sum + transaction.monto, 0);
    return {
      totalSavings,
      totalDebt,
      totalIncome,
      totalExpenses,
      netPosition: totalSavings - totalDebt,
    };
  }, [state]);

  const suggestions = useMemo(() => {
    const categories = uniqueSorted([
      ...state.categories.map((category) => category.name),
      ...state.transactions.map((transaction) => transaction.categoria),
      ...state.budgets.map((budget) => budget.category),
      ...state.recurringPayments.map((payment) => payment.category),
      ...state.debts.map((debt) => debt.linkedCategory || ""),
    ]);
    const subcategories = uniqueSorted(state.transactions.map((transaction) => transaction.subcategoria));
    const descriptions = uniqueSorted(state.transactions.map((transaction) => transaction.descripcion));

    return { categories, descriptions, subcategories };
  }, [state.budgets, state.categories, state.debts, state.recurringPayments, state.transactions]);

  const report = useMemo(
    () => buildReport(state.transactions, reportMonth, reportPeriod, state.categories),
    [reportMonth, reportPeriod, state.categories, state.transactions],
  );
  const previousReport = useMemo(
    () => buildReport(state.transactions, previousReportMonth(reportMonth, reportPeriod), reportPeriod, state.categories),
    [reportMonth, reportPeriod, state.categories, state.transactions],
  );
  const reportComparison = useMemo(
    () => buildReportComparison(report, previousReport, periodMonthLength(reportPeriod)),
    [previousReport, report, reportPeriod],
  );
  const currentMonthReport = useMemo(
    () => buildReport(state.transactions, currentMonth, "month", state.categories),
    [currentMonth, state.categories, state.transactions],
  );
  const forecast = useMemo(() => buildForecast(state, currentMonth), [currentMonth, state]);
  const debtOverview = useMemo(() => buildDebtOverview(state.debts, state.transactions), [state.debts, state.transactions]);
  const creditCardCategories = useMemo(
    () => state.debts.filter(isCreditCard).map((debt) => debt.linkedCategory),
    [state.debts],
  );
  const budgetProgress = useMemo(
    () => buildBudgetProgress(state.transactions, state.budgets, currentMonth, creditCardCategories),
    [creditCardCategories, currentMonth, state.budgets, state.transactions],
  );
  const healthIssues = useMemo(() => buildHealthIssues(state), [state]);

  async function refreshNotificationCapture() {
    if (!isNativeNotificationCaptureAvailable()) return;
    setNotificationCaptureActive(await notificationCaptureEnabled());

    const captured = await capturedNotifications();
    const parsed = [...new Map(captured.map((notification) => [notification.id, notification])).values()]
      .map((notification) => ({ notification, parsed: parseLuloNotification(notification) }))
      .filter((item): item is { notification: Awaited<ReturnType<typeof capturedNotifications>>[number]; parsed: NonNullable<ReturnType<typeof parseLuloNotification>> } => Boolean(item.parsed));
    if (!parsed.length) return;

    parsed.forEach(({ notification }) => pendingNotificationAcks.current.add(notification.id));
    setState((current) => {
      const existingNativeIds = new Set(current.notificationReviews.map((review) => review.nativeId));
      const processedNativeIds = new Set(current.processedNotificationIds ?? []);
      const unprocessed = parsed.filter(({ notification }) => !processedNativeIds.has(notification.id));
      // Re-run persistence when Android redelivers a saved item, so the
      // native queue can be acknowledged even if the finance data is unchanged.
      if (!unprocessed.length) return { ...current };
      const newItems = unprocessed.filter(({ notification }) => !existingNativeIds.has(notification.id));
      const creditCard = current.debts.filter(isCreditCard)[0];
      const automatic = newItems.filter(({ parsed: draft }) => draft.autoPost);
      const automaticTransactions = automatic
        .map(({ parsed: draft }) => createTransaction({
          ...draft.transaction,
          ...(draft.kind === "credit-card-purchase" && creditCard ? { creditCardDebtId: creditCard.id } : {}),
        }));
      const additions = newItems
        .filter(({ parsed: draft }) => !draft.autoPost)
        .map(({ notification, parsed: draft }) =>
          createNotificationReview({
            kind: draft.kind,
            nativeId: notification.id,
            notificationText: notification.text,
            notificationTitle: notification.title,
            receivedAt: notification.receivedAt,
            sourceApp: notification.sourceApp,
            transaction: draft.transaction,
          }),
        );
      let debts = current.debts;
      let savingsAccounts = current.savingsAccounts;
      const postedTransactions = automaticTransactions.map((transaction) => {
        debts = applyTransactionToDebts(debts, transaction);
        const posted = postTransactionToBank(
          savingsAccounts,
          transaction,
          current.debts.filter(isCreditCard).map((debt) => debt.linkedCategory),
        );
        savingsAccounts = posted.savingsAccounts;
        return posted.transaction;
      });
      return registerTransactionCategories({
        ...current,
        debts,
        notificationReviews: additions.length ? [...additions, ...current.notificationReviews] : current.notificationReviews,
        processedNotificationIds: [...processedNativeIds, ...unprocessed.map(({ notification }) => notification.id)],
        savingsAccounts,
        transactions: postedTransactions.length ? [...postedTransactions, ...current.transactions] : current.transactions,
      }, postedTransactions);
    });
  }

  async function enableNotificationCapture() {
    await openNotificationCaptureSettings();
  }

  function addSavingsAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const bankName = normalizeLabel(form.get("bankName"));
    if (!bankName) return;

    setState((current) => ({
      ...current,
      savingsAccounts: [
        ...current.savingsAccounts,
        createSavingsAccount({ bankName, balance: toNumber(form.get("balance")) }),
      ],
    }));
    event.currentTarget.reset();
  }

  function addDebt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = normalizeLabel(form.get("name"));
    if (!name) return;

    const asCreditCard = form.get("isCreditCard") === "on";

    setState((current) => ({
      ...current,
      debts: [
        ...current.debts,
        createDebt({
          name,
          currentBalance: toNumber(form.get("currentBalance")),
          monthlyPayment: toNumber(form.get("monthlyPayment")),
          dueDate: String(form.get("dueDate") || ""),
          notes: normalizeLabel(form.get("notes")),
          ...(asCreditCard
            ? {
                isCreditCard: true,
                linkedCategory: normalizeLabel(form.get("linkedCategory")) || "TC",
                cutoffDay: clampDueDay(toNumber(form.get("cutoffDay"))),
                payments: [],
              }
            : {}),
        }),
      ],
    }));
    event.currentTarget.reset();
  }

  function addTransaction(event: FormEvent<HTMLFormElement>, monto: number) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(event.currentTarget);
    const fecha = String(form.get("fecha") || todayIso());
    const tipo = String(form.get("tipo") || "Gasto") as TransactionType;
    const categoria = normalizeLabel(form.get("categoria"));
    const subcategoria = normalizeLabel(form.get("subcategoria"));
    const descripcion = normalizeLabel(form.get("descripcion"));
    if (!categoria || !descripcion) return;

    setState((current) => {
      const transaction = createTransaction({
        fecha,
        gastoIngresoAhorro: tipo,
        categoria,
        subcategoria,
        descripcion,
        monto,
      });

      return appendPostedTransaction(current, transaction, String(form.get("bankAccountId") || "") || undefined);
    });

    const keepFastFields = form.get("keepFastFields") === "on";
    formElement.reset();
    setFormFieldValue(formElement, "fecha", keepFastFields ? fecha : todayIso());
    if (keepFastFields) {
      setFormFieldValue(formElement, "tipo", tipo);
      setFormFieldValue(formElement, "categoria", categoria);
      setFormFieldValue(formElement, "subcategoria", subcategoria);
      focusFormField(formElement, "descripcion");
      return;
    }
    focusFormField(formElement, "categoria");
  }

  function addVoiceTransaction(draft: VoiceTransactionDraft) {
    setState((current) => {
      const transaction = createTransaction({
        fecha: todayIso(),
        gastoIngresoAhorro: draft.gastoIngresoAhorro,
        categoria: draft.categoria,
        subcategoria: draft.subcategoria,
        descripcion: draft.descripcion,
        monto: draft.monto,
      });
      return appendPostedTransaction(current, transaction);
    });
  }

  function confirmNotificationReview(id: string, patch: Omit<Transaction, "id">) {
    const review = state.notificationReviews.find((item) => item.id === id);
    const categoria = normalizeLabel(patch.categoria);
    const descripcion = normalizeLabel(patch.descripcion);
    if (!review || !categoria || !descripcion || patch.monto <= 0) return;

    const soleCreditCard = review.kind === "credit-card-purchase"
      ? state.debts.filter(isCreditCard)[0]
      : undefined;
    const transaction = createTransaction({
      ...patch,
      categoria,
      descripcion,
      subcategoria: normalizeLabel(patch.subcategoria),
      ...(soleCreditCard ? { creditCardDebtId: soleCreditCard.id } : {}),
    });

    setState((current) => {
      if (!current.notificationReviews.some((item) => item.id === id)) return current;
      return appendPostedTransaction({
        ...current,
        notificationReviews: current.notificationReviews.filter((item) => item.id !== id),
        processedNotificationIds: Array.from(new Set([...(current.processedNotificationIds ?? []), review.nativeId])),
      }, transaction);
    });
  }

  function dismissNotificationReview(id: string) {
    setState((current) => {
      const review = current.notificationReviews.find((item) => item.id === id);
      if (!review) return current;
      return {
        ...current,
        notificationReviews: current.notificationReviews.filter((item) => item.id !== id),
        processedNotificationIds: Array.from(new Set([...(current.processedNotificationIds ?? []), review.nativeId])),
      };
    });
  }

  function addBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const category = normalizeLabel(form.get("category"));
    if (!category) return;

    setState((current) => {
      const nextBudget = createBudget({ category, monthlyLimit: toNumber(form.get("monthlyLimit")) });
      const existingKey = budgetKey(nextBudget);
      const budgets = current.budgets.some((budget) => budgetKey(budget) === existingKey)
        ? current.budgets.map((budget) => (budgetKey(budget) === existingKey ? { ...budget, ...nextBudget, id: budget.id } : budget))
        : [...current.budgets, nextBudget];

      return { ...current, budgets };
    });
    event.currentTarget.reset();
  }

  function addRecurringPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = normalizeLabel(form.get("name"));
    const category = normalizeLabel(form.get("category"));
    if (!name || !category) return;

    setState((current) => ({
      ...current,
      recurringPayments: [
        ...current.recurringPayments,
        createRecurringPayment({
          name,
          type: String(form.get("type") || "Gasto") as TransactionType,
          category,
          amount: toNumber(form.get("amount")),
          dueDay: clampDueDay(toNumber(form.get("dueDay"))),
          active: true,
        }),
      ],
    }));
    event.currentTarget.reset();
  }

  function removeSavingsAccount(id: string) {
    setState((current) => ({
      ...current,
      savingsAccounts: current.savingsAccounts.filter((account) => account.id !== id),
    }));
  }

  function updateSavingsAccount(id: string, patch: Partial<SavingsAccount>) {
    setState((current) => ({
      ...current,
      savingsAccounts: current.savingsAccounts.map((account) =>
        account.id === id ? { ...account, ...patch } : account,
      ),
    }));
  }

  function removeDebt(id: string) {
    setState((current) => ({
      ...current,
      debts: current.debts.filter((debt) => debt.id !== id),
    }));
  }

  function updateDebt(id: string, patch: Partial<Debt>) {
    setState((current) => ({
      ...current,
      debts: current.debts.map((debt) => (debt.id === id ? { ...debt, ...patch } : debt)),
    }));
  }

  function postDebtPayment(id: string) {
    const debt = state.debts.find((item) => item.id === id);
    if (!debt || debt.monthlyPayment <= 0 || debt.currentBalance <= 0) return;

    const transaction = transactionFromDebtPayment(debt, todayIso());
    const alreadyExists = state.transactions.some((item) => transactionKey(item) === transactionKey(transaction));
    if (alreadyExists && !window.confirm("This debt payment already exists as a transaction for today. Post another copy?")) return;

    setState((current) => registerTransactionCategories({
      ...current,
      debts: current.debts.map((item) => (item.id === id ? applyDebtPayment(item) : item)),
      transactions: [transaction, ...current.transactions],
    }, [transaction]));
    setActiveSection("current");
    setCurrentSub("transactions");
  }

  function payCreditCard(id: string, fromAccountId?: string) {
    const debt = state.debts.find((item) => item.id === id);
    if (!debt || !isCreditCard(debt)) return;

    const amount = creditCardBalance(debt, state.transactions);
    if (amount <= 0) {
      window.alert("This card has no balance to pay right now.");
      return;
    }

    const account = fromAccountId ? state.savingsAccounts.find((item) => item.id === fromAccountId) : undefined;
    const suffix = account ? ` from ${account.bankName}` : "";
    if (!window.confirm(`Pay ${formatCurrency(amount)} toward ${debt.name}${suffix}? This clears the card balance.`)) return;

    setState((current) => ({
      ...current,
      debts: current.debts.map((item) =>
        item.id === id ? applyCreditCardPayment(item, amount, todayIso(), fromAccountId).debt : item,
      ),
      savingsAccounts: account
        ? current.savingsAccounts.map((item) =>
            item.id === fromAccountId ? { ...item, balance: item.balance - amount } : item,
          )
        : current.savingsAccounts,
    }));
  }

  function removeTransaction(id: string) {
    setState((current) => {
      const transaction = current.transactions.find((item) => item.id === id);
      if (!transaction) return current;

      return {
        ...current,
        debts: reverseTransactionFromDebts(current.debts, transaction),
        savingsAccounts: reverseTransactionFromSavingsAccounts(current.savingsAccounts, transaction),
        transactions: current.transactions.filter((item) => item.id !== id),
      };
    });
  }

  function removeBudget(id: string) {
    setState((current) => ({
      ...current,
      budgets: current.budgets.filter((budget) => budget.id !== id),
    }));
  }

  function updateBudget(id: string, patch: Partial<Budget>) {
    setState((current) => ({
      ...current,
      budgets: current.budgets.map((budget) => (budget.id === id ? { ...budget, ...patch } : budget)),
    }));
  }

  function updateTransaction(id: string, patch: Partial<Transaction>) {
    setState((current) => {
      const previousTransaction = current.transactions.find((transaction) => transaction.id === id);
      if (!previousTransaction) return current;

      const nextTransaction = { ...previousTransaction, ...patch };
      const revertedDebts = reverseTransactionFromDebts(current.debts, previousTransaction);
      const creditCardCategories = current.debts.filter(isCreditCard).map((debt) => debt.linkedCategory);
      const revertedSavingsAccounts = reverseTransactionFromSavingsAccounts(current.savingsAccounts, previousTransaction);
      const posted = previousTransaction.bankBalanceImpact
        ? postTransactionToBank(revertedSavingsAccounts, nextTransaction, creditCardCategories, previousTransaction.bankBalanceImpact.accountId)
        : { transaction: nextTransaction, savingsAccounts: revertedSavingsAccounts };

      return registerTransactionCategories({
        ...current,
        debts: applyTransactionToDebts(revertedDebts, nextTransaction),
        savingsAccounts: posted.savingsAccounts,
        transactions: current.transactions.map((transaction) => (transaction.id === id ? posted.transaction : transaction)),
      }, [posted.transaction]);
    });
  }

  function removeRecurringPayment(id: string) {
    setState((current) => ({
      ...current,
      recurringPayments: current.recurringPayments.filter((payment) => payment.id !== id),
    }));
  }

  function updateRecurringPayment(id: string, patch: Partial<RecurringPayment>) {
    setState((current) => ({
      ...current,
      recurringPayments: current.recurringPayments.map((payment) =>
        payment.id === id ? { ...payment, ...patch } : payment,
      ),
    }));
  }

  function postRecurringPayment(id: string) {
    const payment = state.recurringPayments.find((item) => item.id === id);
    if (!payment) return;

    const transaction = transactionFromRecurringPayment(payment, todayIso());
    const alreadyExists = state.transactions.some((item) => transactionKey(item) === transactionKey(transaction));
    if (alreadyExists && !window.confirm("This recurring item already exists as a transaction for today. Post another copy?")) return;

    setState((current) => transaction.gastoIngresoAhorro === "Ingreso" ? appendPostedTransaction(current, transaction) : registerTransactionCategories({
      ...current,
      transactions: [transaction, ...current.transactions],
    }, [transaction]));
    setActiveSection("current");
    setCurrentSub("transactions");
  }

  function loadSampleData() {
    const hasData =
      state.savingsAccounts.length ||
      state.debts.length ||
      state.transactions.length ||
      state.budgets.length ||
      state.categories.length ||
      state.recurringPayments.length;
    if (hasData && !window.confirm("Replace current local data with sample data?")) return;

    setState(createSampleState());
    setImportSummary("Sample data loaded.");
  }

  function clearLocalData() {
    if (!window.confirm("Clear all local finance data from this app?")) return;

    setState(createEmptyState());
    setImportSummary("Local data cleared.");
  }

  async function installApp() {
    if (!installPrompt) return;

    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    setInstallPrompt(null);
    if (choice.outcome === "accepted") setIsStandalone(true);
  }

  async function exportBackup() {
    const exportedAt = new Date().toISOString();
    const payload = JSON.stringify({ exportedAt, version: 1, state }, null, 2);
    const filename = `money-manager-backup-${todayIso()}.json`;
    try {
      const nativeSave = saveAndroidBackup(filename, payload);
      if (nativeSave) {
        if (!(await nativeSave).saved) {
          setImportSummary("Backup save canceled.");
          return;
        }
      } else {
        downloadFile(filename, payload, "application/json");
      }
    } catch {
      setImportSummary("The backup could not be saved.");
      return;
    }
    const nextMeta = { lastExportAt: exportedAt };
    setBackupMeta(nextMeta);
    saveBackupMeta(nextMeta);
    setImportSummary(`Backup downloaded at ${formatDateTime(exportedAt)}.`);
  }

  function downloadFile(filename: string, contents: string, type: string) {
    const blob = new Blob([contents], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportCsv(kind: CsvKind) {
    if (kind === "transactions") {
      downloadFile(
        `transactions-${todayIso()}.csv`,
        toCsv([
          ["fecha", "gasto/ingreso/Ahorro", "Categoria", "Subcategoria", "descripcion", "monto"],
          ...state.transactions.map((transaction) => [
            transaction.fecha,
            transaction.gastoIngresoAhorro,
            transaction.categoria,
            transaction.subcategoria,
            transaction.descripcion,
            transaction.monto,
          ]),
        ]),
        "text/csv;charset=utf-8",
      );
      return;
    }

    if (kind === "savings") {
      downloadFile(
        `savings-${todayIso()}.csv`,
        toCsv([
          ["bank_name", "balance"],
          ...state.savingsAccounts.map((account) => [account.bankName, account.balance]),
        ]),
        "text/csv;charset=utf-8",
      );
      return;
    }

    if (kind === "recurring") {
      downloadFile(
        `recurring-payments-${todayIso()}.csv`,
        toCsv([
          ["name", "type", "category", "amount", "due_day", "active"],
          ...state.recurringPayments.map((payment) => [
            payment.name,
            payment.type,
            payment.category,
            payment.amount,
            payment.dueDay,
            payment.active ? "true" : "false",
          ]),
        ]),
        "text/csv;charset=utf-8",
      );
      return;
    }

    if (kind === "budgets") {
      downloadFile(
        `budgets-${todayIso()}.csv`,
        toCsv([
          ["category", "monthly_limit"],
          ...state.budgets.map((budget) => [budget.category, budget.monthlyLimit]),
        ]),
        "text/csv;charset=utf-8",
      );
      return;
    }

    if (kind === "categories") {
      downloadFile(
        `categories-${todayIso()}.csv`,
        toCsv([
          ["name", "type", "color"],
          ...state.categories.map((category) => [category.name, category.type, category.color]),
        ]),
        "text/csv;charset=utf-8",
      );
      return;
    }

    downloadFile(
      `debts-${todayIso()}.csv`,
      toCsv([
        ["name", "current_balance", "monthly_payment", "due_date", "notes"],
        ...state.debts.map((debt) => [
          debt.name,
          debt.currentBalance,
          debt.monthlyPayment,
          debt.dueDate,
          debt.notes,
        ]),
      ]),
      "text/csv;charset=utf-8",
    );
  }

  async function importCsv(event: ChangeEvent<HTMLInputElement>, kind: CsvKind) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const rows = parseCsv(await file.text());
      const [header = [], ...body] = rows;

      if (kind === "transactions") {
        const parsed = body
          .map((row) => parseTransactionRow(header, row))
          .filter((transaction): transaction is Transaction => Boolean(transaction));
        const existingKeys = new Set(state.transactions.map(transactionKey));
        const imported = parsed.filter((transaction) => {
          const key = transactionKey(transaction);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });

        setState((current) => registerTransactionCategories({ ...current, transactions: [...imported, ...current.transactions] }, imported));
        setImportSummary(importMessage("transactions", imported.length, parsed.length - imported.length, body.length - parsed.length));
        return;
      }

      if (kind === "savings") {
        const parsed = body
          .map((row) => parseSavingsRow(header, row))
          .filter((account): account is SavingsAccount => Boolean(account));
        const existingKeys = new Set(state.savingsAccounts.map(savingsKey));
        const imported = parsed.filter((account) => {
          const key = savingsKey(account);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });

        setState((current) => ({ ...current, savingsAccounts: [...current.savingsAccounts, ...imported] }));
        setImportSummary(importMessage("savings", imported.length, parsed.length - imported.length, body.length - parsed.length));
        return;
      }

      if (kind === "recurring") {
        const parsed = body
          .map((row) => parseRecurringPaymentRow(header, row))
          .filter((payment): payment is RecurringPayment => Boolean(payment));
        const existingKeys = new Set(state.recurringPayments.map(recurringPaymentKey));
        const imported = parsed.filter((payment) => {
          const key = recurringPaymentKey(payment);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });

        setState((current) => ({ ...current, recurringPayments: [...current.recurringPayments, ...imported] }));
        setImportSummary(importMessage("recurring payments", imported.length, parsed.length - imported.length, body.length - parsed.length));
        return;
      }

      if (kind === "budgets") {
        const parsed = body
          .map((row) => parseBudgetRow(header, row))
          .filter((budget): budget is Budget => Boolean(budget));
        const existingKeys = new Set(state.budgets.map(budgetKey));
        const imported = parsed.filter((budget) => {
          const key = budgetKey(budget);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });

        setState((current) => ({ ...current, budgets: [...current.budgets, ...imported] }));
        setImportSummary(importMessage("budgets", imported.length, parsed.length - imported.length, body.length - parsed.length));
        return;
      }

      if (kind === "categories") {
        const parsed = body
          .map((row) => parseCategoryRow(header, row))
          .filter((category): category is Category => Boolean(category));
        const existingKeys = new Set(state.categories.map(categoryKey));
        const imported = parsed.filter((category) => {
          const key = categoryKey(category);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });

        setState((current) => ({ ...current, categories: [...current.categories, ...imported] }));
        setImportSummary(importMessage("categories", imported.length, parsed.length - imported.length, body.length - parsed.length));
        return;
      }

      const parsed = body.map((row) => parseDebtRow(header, row)).filter((debt): debt is Debt => Boolean(debt));
      const existingKeys = new Set(state.debts.map(debtKey));
      const imported = parsed.filter((debt) => {
        const key = debtKey(debt);
        if (existingKeys.has(key)) return false;
        existingKeys.add(key);
        return true;
      });

      setState((current) => ({ ...current, debts: [...current.debts, ...imported] }));
      setImportSummary(importMessage("debts", imported.length, parsed.length - imported.length, body.length - parsed.length));
    } catch {
      setImportSummary("The selected CSV file could not be imported.");
    } finally {
      event.target.value = "";
    }
  }

  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const nextState = parseFinanceBackup(parsed);
      if (!nextState) {
        setImportSummary("This file is not a valid PACO Money backup.");
        return;
      }
      const counts = financeRecordCounts(nextState);
      const message = `Restore this backup and replace current local data?\n\nBackup contains ${counts.transactions} transactions, ${counts.savingsAccounts} bank balances, ${counts.debts} debts, ${counts.budgets} budgets, ${counts.categories} categories, and ${counts.recurringPayments} recurring items.`;
      if (!window.confirm(message)) return;

      setState(nextState);
      setImportSummary(`Backup restored from ${file.name}.`);
    } catch {
      setImportSummary("The selected backup file could not be read.");
    } finally {
      event.target.value = "";
    }
  }

  if (!loaded) {
    return (
      <main className="app-shell">
        <div className="app-loading">Loading your data…</div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <nav className="tabs primary-tabs" aria-label="Primary">
          <TabButton icon={<ArrowLeft size={22} />} iconOnly label="Past" tab="past" active={activeSection} onClick={setActiveSection} />
          <TabButton icon={<ArrowDown size={22} />} iconOnly label="Current month" tab="current" active={activeSection} onClick={setActiveSection} />
          <TabButton icon={<ArrowRight size={22} />} iconOnly label="Future" tab="future" active={activeSection} onClick={setActiveSection} />
        </nav>
        <nav className="tabs settings-tab" aria-label="Settings">
          <TabButton
            icon={<img alt="" className="pacolin-settings" src="pacolin.png" />}
            iconOnly
            label="Settings"
            tab="settings"
            active={activeSection}
            onClick={setActiveSection}
            badge={healthIssues.length}
          />
        </nav>
      </header>

      <section className="content">
        <div className={activeSection === "settings" ? undefined : "section-animate"} key={activeSection}>
        {activeSection === "current" && (
          <>
            <nav className="subnav current-subnav" aria-label="Current month sections">
              <TabButton icon={<LayoutDashboard size={16} />} label="Overview" phoneIconOnly tab="overview" active={currentSub} onClick={setCurrentSub} />
              <TabButton icon={<Plus size={18} />} label="Transactions" phoneIconOnly tab="transactions" active={currentSub} onClick={setCurrentSub} />
              <TabButton icon={<BarChart3 size={16} />} label="Budgets" phoneIconOnly tab="budgets" active={currentSub} onClick={setCurrentSub} />
            </nav>
            {currentSub === "overview" && (
              <Dashboard
                budgetProgress={budgetProgress}
                savingsAccounts={state.savingsAccounts}
                debts={state.debts}
                currentMonthReport={currentMonthReport}
                transactions={state.transactions}
                totals={totals}
                healthIssues={healthIssues}
                onNavigate={navigate}
              />
            )}
            {currentSub === "transactions" && (
              <TransactionsView
                notificationReviews={state.notificationReviews}
                accounts={state.savingsAccounts}
                transactions={state.transactions}
                onAdd={addTransaction}
                onConfirmNotification={confirmNotificationReview}
                onDismissNotification={dismissNotificationReview}
                onRefreshNotifications={refreshNotificationCapture}
                onVoiceAdd={addVoiceTransaction}
                onRemove={removeTransaction}
                onUpdate={updateTransaction}
                suggestions={suggestions}
              />
            )}
            {currentSub === "budgets" && (
              <BudgetsView
                budgetProgress={budgetProgress}
                budgets={state.budgets}
                onAdd={addBudget}
                onRemove={removeBudget}
                onUpdate={updateBudget}
                suggestions={suggestions}
              />
            )}
          </>
        )}

      <div hidden={activeSection !== "current" || currentSub !== "budgets"}>
        <BudgetCoach state={state} day={localDay} cardCategories={creditCardCategories} downloadFile={downloadFile} />
      </div>

      {activeSection === "past" && (
        <ReportsView
          comparison={reportComparison}
          month={reportMonth}
          onMonthChange={setReportMonth}
          onPeriodChange={setReportPeriod}
          period={reportPeriod}
          report={report}
          />
        )}

        {activeSection === "future" && (
          <FutureView
            forecast={forecast}
            onAdd={addRecurringPayment}
            onPostDebt={postDebtPayment}
            onPost={postRecurringPayment}
            onRemove={removeRecurringPayment}
            onUpdate={updateRecurringPayment}
            recurringPayments={state.recurringPayments}
            suggestions={suggestions}
          />
        )}

        {activeSection === "settings" && (
          <>
            <nav className="subnav" aria-label="Settings sections">
              <TabButton icon={<Landmark size={16} />} label="Bank Balance" tab="savings" active={settingsSub} onClick={setSettingsSub} />
              <TabButton icon={<Scale size={16} />} label="Debts" tab="debts" active={settingsSub} onClick={setSettingsSub} />
              <TabButton icon={<Download size={16} />} label="Backup" tab="backup" active={settingsSub} onClick={setSettingsSub} />
              <TabButton icon={<AlertTriangle size={16} />} label="Health" tab="health" active={settingsSub} onClick={setSettingsSub} badge={healthIssues.length} />
              <TabButton icon={<Smartphone size={16} />} label="Install" tab="install" active={settingsSub} onClick={setSettingsSub} />
            </nav>
            {settingsSub === "savings" && (
              <SavingsView
                accounts={state.savingsAccounts}
                onAdd={addSavingsAccount}
                onRemove={removeSavingsAccount}
                onUpdate={updateSavingsAccount}
              />
            )}
            {settingsSub === "debts" && (
              <DebtsView
                accounts={state.savingsAccounts}
                debtOverview={debtOverview}
                debts={state.debts}
                onAdd={addDebt}
                onPayCard={payCreditCard}
                onPostPayment={postDebtPayment}
                onRemove={removeDebt}
                onUpdate={updateDebt}
                transactions={state.transactions}
              />
            )}
            {settingsSub === "backup" && (
              <BackupView
                backupMeta={backupMeta}
                onCsvExport={exportCsv}
                onCsvImport={importCsv}
                onExport={exportBackup}
                onImport={importBackup}
                importSummary={importSummary}
                onClearData={clearLocalData}
                onLoadSampleData={loadSampleData}
                state={state}
              />
            )}
            {settingsSub === "health" && <HealthView issues={healthIssues} onNavigate={navigate} state={state} />}
            {settingsSub === "install" && (
              <InstallView
                canInstall={Boolean(installPrompt)}
                isOnline={isOnline}
                isStandalone={isStandalone}
                onInstall={installApp}
                onOpenNotificationSettings={enableNotificationCapture}
                onRefreshNotificationCapture={refreshNotificationCapture}
                notificationCaptureActive={notificationCaptureActive}
                serviceWorkerReady={serviceWorkerReady}
              />
            )}
          </>
        )}
        </div>
      </section>
    </main>
  );
}

function TabButton<T extends string>({
  active,
  badge,
  icon,
  iconOnly = false,
  label,
  onClick,
  phoneIconOnly = false,
  tab,
}: {
  active: T;
  badge?: number;
  icon: React.ReactNode;
  iconOnly?: boolean;
  label: string;
  onClick: (tab: T) => void;
  phoneIconOnly?: boolean;
  tab: T;
}) {
  return (
    <button
      aria-label={iconOnly || phoneIconOnly ? label : undefined}
      aria-pressed={active === tab}
      className={`${active === tab ? "tab active" : "tab"}${iconOnly ? " icon-only" : ""}${phoneIconOnly ? " phone-icon-only" : ""}`}
      onClick={() => onClick(tab)}
      type="button"
    >
      {icon}
      {!iconOnly ? <span>{label}</span> : null}
      {badge ? <span className="tab-badge">{badge}</span> : null}
    </button>
  );
}

function Dashboard({
  budgetProgress,
  currentMonthReport,
  debts,
  healthIssues,
  onNavigate,
  savingsAccounts,
  totals,
  transactions,
}: {
  budgetProgress: BudgetProgress[];
  currentMonthReport: ReportData;
  debts: Debt[];
  healthIssues: HealthIssue[];
  onNavigate: NavigateFn;
  savingsAccounts: SavingsAccount[];
  totals: {
    totalSavings: number;
    totalDebt: number;
    totalIncome: number;
    totalExpenses: number;
    netPosition: number;
  };
  transactions: Transaction[];
}) {
  const lifetimeFlowData = [
    { name: "Ingreso", value: totals.totalIncome },
    { name: "Gasto", value: totals.totalExpenses },
  ];
  const currentMonthFlowData = [
    { name: "Ingreso", value: currentMonthReport.totals.income },
    { name: "Gasto", value: currentMonthReport.totals.expenses },
  ];
  const setupItems: SetupItem[] = [
    {
      cta: "Add a bank",
      done: savingsAccounts.length > 0,
      label: "Add your bank balances",
      section: "settings",
      sub: "savings",
      value: `${savingsAccounts.length} bank${savingsAccounts.length === 1 ? "" : "s"}`,
    },
    {
      cta: "Add a debt",
      done: debts.length > 0,
      label: "Add debts if you have any",
      section: "settings",
      sub: "debts",
      value: `${debts.length} debt${debts.length === 1 ? "" : "s"}`,
    },
    {
      cta: "Add or import",
      done: transactions.length > 0,
      label: "Add or import transactions",
      section: "current",
      sub: "transactions",
      value: `${transactions.length} row${transactions.length === 1 ? "" : "s"}`,
    },
  ];
  const setupComplete = setupItems.every((item) => item.done);
  const isFirstRun = savingsAccounts.length === 0 && debts.length === 0 && transactions.length === 0 && budgetProgress.length === 0;
  const overBudgetCount = budgetProgress.filter((item) => item.status === "over").length;
  const nearBudgetCount = budgetProgress.filter((item) => item.status === "near").length;
  const averageBudgetUsed = budgetProgress.length
    ? Math.round(budgetProgress.reduce((sum, item) => sum + item.percentUsed, 0) / budgetProgress.length)
    : 0;
  const debtsForChart = debts.map((debt) => ({ ...debt, currentBalance: effectiveDebtBalance(debt, transactions) }));

  if (isFirstRun) {
    return <Welcome onNavigate={onNavigate} />;
  }

  return (
    <div className="stack">
      <Header eyebrow={null} title="Dashboard" subtitle="Your current position and this month's movement." />
      {!setupComplete ? <SetupChecklist items={setupItems} onNavigate={onNavigate} /> : null}
      <div className="metric-grid dashboard-summary">
        <Metric label="Bank balance" value={formatCurrency(totals.totalSavings)} tone="positive" />
        <Metric label="Total debt" value={formatCurrency(totals.totalDebt)} tone="negative" />
        <Metric label="Net position" value={formatCurrency(totals.netPosition)} tone={totals.netPosition >= 0 ? "positive" : "negative"} />
        <Metric
          label="Budget pressure"
          value={budgetProgress.length ? `${averageBudgetUsed}% used` : "No budgets"}
          tone={overBudgetCount ? "negative" : nearBudgetCount ? "neutral" : "positive"}
        />
      </div>

      <section className="stack compact-stack">
        <div className="section-subtitle">
          <h3>Current month</h3>
          <span>{currentMonthReport.label}</span>
        </div>
        <div className="metric-grid dashboard-summary">
          <Metric label="Month income" value={formatCurrency(currentMonthReport.totals.income)} tone="positive" />
          <Metric label="Month expenses" value={formatCurrency(currentMonthReport.totals.expenses)} tone="negative" />
          <Metric
            label="Month net flow"
            value={formatCurrency(currentMonthReport.totals.netFlow)}
            tone={currentMonthReport.totals.netFlow >= 0 ? "positive" : "negative"}
          />
          <Metric label="Transactions" value={currentMonthReport.filteredTransactions.length.toString()} tone="neutral" />
        </div>
      </section>

      <BudgetSummary progress={budgetProgress} onNavigate={onNavigate} />

      <ChartPanel title="Lifetime transaction totals" empty={transactions.length === 0}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={lifetimeFlowData}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" />
            <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
            <Tooltip formatter={(value) => formatCurrency(Number(value))} />
            <Bar dataKey="value" fill={chartGold} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      <ChartPanel title="Debt by name" empty={debts.length === 0}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={debtsForChart}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" />
            <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
            <Tooltip formatter={(value) => formatCurrency(Number(value))} />
            <Bar dataKey="currentBalance" fill={chartGold} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      <div className="chart-grid">
        <ChartPanel title="Current month flow" empty={currentMonthReport.filteredTransactions.length === 0}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={currentMonthFlowData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" />
              <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
              <Tooltip formatter={(value) => formatCurrency(Number(value))} />
              <Bar dataKey="value" fill={chartGold} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="Current month expenses" empty={currentMonthReport.categoryExpenses.length === 0}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={currentMonthReport.categoryExpenses}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" />
              <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
              <Tooltip formatter={(value) => formatCurrency(Number(value))} />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {currentMonthReport.categoryExpenses.map((category) => (
                  <Cell key={category.name} fill={category.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      </div>
    </div>
  );
}

function BudgetSummary({ onNavigate, progress }: { onNavigate: NavigateFn; progress: BudgetProgress[] }) {
  if (!progress.length) {
    return (
      <section className="panel action-panel">
        <div className="panel-title">
          <BarChart3 size={18} />
          <h3>Budgets</h3>
        </div>
        <p className="panel-copy">Set category limits to see how this month is tracking before expenses surprise you.</p>
        <button className="secondary-button" onClick={() => onNavigate("current", "budgets")} type="button">
          Create budgets
        </button>
      </section>
    );
  }

  return (
    <section className="panel action-panel">
      <div className="section-subtitle">
        <h3>Budget progress</h3>
        <button className="secondary-button" onClick={() => onNavigate("current", "budgets")} type="button">
          Manage
        </button>
      </div>
      <div className="budget-list">
        {progress.slice(0, 4).map((item) => (
          <BudgetProgressItem item={item} key={item.budget.id} />
        ))}
      </div>
    </section>
  );
}

function BudgetProgressItem({ item }: { item: BudgetProgress }) {
  const cappedPercent = Math.min(item.percentUsed, 100);
  return (
    <article className={`budget-item ${item.status}`}>
      <div className="budget-item-header">
        <strong>{item.budget.category}</strong>
        <span>{item.percentUsed}%</span>
      </div>
      <div className="budget-bar" aria-label={`${item.budget.category} budget progress`}>
        <span style={{ width: `${cappedPercent}%` }} />
      </div>
      <div className="budget-item-footer">
        <span>{formatCurrency(item.spent)} spent</span>
        <span>{item.remaining >= 0 ? `${formatCurrency(item.remaining)} left` : `${formatCurrency(Math.abs(item.remaining))} over`}</span>
      </div>
    </article>
  );
}

type SetupItem = {
  cta: string;
  done: boolean;
  label: string;
  section: Section;
  sub?: CurrentSub | SettingsSub;
  value: string;
};

function SetupChecklist({ items, onNavigate }: { items: SetupItem[]; onNavigate: NavigateFn }) {
  return (
    <section className="setup-panel">
      <div className="panel-title">
        <CheckCircle2 size={18} />
        <h3>Setup checklist</h3>
      </div>
      <div className="setup-list">
        {items.map((item) =>
          item.done ? (
            <div className="setup-item done" key={item.label}>
              <CheckCircle2 size={18} />
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ) : (
            <button
              className="setup-item actionable"
              key={item.label}
              onClick={() => onNavigate(item.section, item.sub)}
              type="button"
            >
              <Circle size={18} />
              <span>{item.label}</span>
              <strong>
                {item.cta}
                <ArrowRight size={14} />
              </strong>
            </button>
          ),
        )}
      </div>
    </section>
  );
}

function Welcome({ onNavigate }: { onNavigate: NavigateFn }) {
  return (
    <div className="stack">
      <section className="welcome-panel">
        <div className="welcome-badge">
          <Sparkles size={20} />
        </div>
        <h2>PACO Money</h2>
        <div className="welcome-actions">
          <button className="welcome-action primary" onClick={() => onNavigate("settings", "backup")} type="button">
            <Upload size={18} />
            <span>
              <strong>Import my data</strong>
            </span>
            <ArrowRight size={16} />
          </button>
          <button className="welcome-action" onClick={() => onNavigate("settings", "savings")} type="button">
            <Landmark size={18} />
            <span>
              <strong>Add a bank</strong>
            </span>
            <ArrowRight size={16} />
          </button>
          <button className="welcome-action" onClick={() => onNavigate("current", "transactions")} type="button">
            <ReceiptText size={18} />
            <span>
              <strong>Add a transaction</strong>
            </span>
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
    </div>
  );
}

function BudgetsView({
  budgetProgress,
  budgets,
  onAdd,
  onRemove,
  onUpdate,
  suggestions,
}: {
  budgetProgress: BudgetProgress[];
  budgets: Budget[];
  onAdd: (event: FormEvent<HTMLFormElement>) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Budget>) => void;
  suggestions: {
    categories: string[];
    descriptions: string[];
    subcategories: string[];
  };
}) {
  return (
    <div className="stack">
      <Header eyebrow={null} title="Budgets" subtitle="Set monthly category limits and watch current-month progress." />
      <form className="entry-form" onSubmit={onAdd}>
        <label>
          Category
          <input list="budget-category-options" name="category" placeholder="Personal" required />
        </label>
        <label>
          Monthly limit
          <input name="monthlyLimit" inputMode="decimal" placeholder="700000" required />
        </label>
        <button className="primary-button" type="submit">
          <Plus size={18} />
          Save budget
        </button>
        <Datalist id="budget-category-options" options={suggestions.categories} />
      </form>

      <section className="panel action-panel">
        <div className="panel-title">
          <BarChart3 size={18} />
          <h3>This month</h3>
        </div>
        {budgetProgress.length ? (
          <div className="budget-list">
            {budgetProgress.map((item) => (
              <BudgetProgressItem item={item} key={item.budget.id} />
            ))}
          </div>
        ) : (
          <div className="empty-state">Create a budget to track spending against it.</div>
        )}
      </section>

      <BudgetsTable budgets={budgets} onRemove={onRemove} onUpdate={onUpdate} />
    </div>
  );
}

function formatPayoffMonths(months: number | null) {
  if (months == null) return "Set payment";
  if (months === 0) return "Paid";
  return `${months} mo`;
}

function formatSignedCurrency(value: number) {
  if (value === 0) return formatCurrency(0);
  return `${value > 0 ? "+" : "-"}${formatCurrency(Math.abs(value))}`;
}

function formatDateTime(value: string) {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function financeRecordCounts(state: FinanceState) {
  return {
    budgets: state.budgets.length,
    categories: state.categories.length,
    debts: state.debts.length,
    notificationReviews: state.notificationReviews.length,
    recurringPayments: state.recurringPayments.length,
    savingsAccounts: state.savingsAccounts.length,
    transactions: state.transactions.length,
  };
}

function totalFinanceRecords(state: FinanceState) {
  const counts = financeRecordCounts(state);
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

function SavingsView({
  accounts,
  onAdd,
  onRemove,
  onUpdate,
}: {
  accounts: SavingsAccount[];
  onAdd: (event: FormEvent<HTMLFormElement>) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<SavingsAccount>) => void;
}) {
  return (
    <div className="stack">
      <Header title="Bank Balance" subtitle="Register each bank and the money currently available there." />
      <form className="entry-form" onSubmit={onAdd}>
        <label>
          Bank name
          <input name="bankName" placeholder="Lulo Bank" required />
        </label>
        <label>
          Balance
          <input name="balance" inputMode="decimal" placeholder="2500000" required />
        </label>
        <button className="primary-button" type="submit">
          <Plus size={18} />
          Add bank
        </button>
      </form>
      <SavingsTable accounts={accounts} onRemove={onRemove} onUpdate={onUpdate} />
    </div>
  );
}

function DebtsView({
  accounts,
  debtOverview,
  debts,
  onAdd,
  onPayCard,
  onPostPayment,
  onRemove,
  onUpdate,
  transactions,
}: {
  accounts: SavingsAccount[];
  debtOverview: DebtOverview;
  debts: Debt[];
  onAdd: (event: FormEvent<HTMLFormElement>) => void;
  onPayCard: (id: string, fromAccountId?: string) => void;
  onPostPayment: (id: string) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Debt>) => void;
  transactions: Transaction[];
}) {
  const [creditCardMode, setCreditCardMode] = useState(false);
  const creditCards = debts.filter((debt) => isCreditCard(debt));
  const regularDebts = debts.filter((debt) => !isCreditCard(debt));

  return (
    <div className="stack">
      <Header title="Debts" subtitle="Track what you owe, plus credit cards that float with spending." />
      <section className="panel debt-clarity">
        <div className="panel-title">
          <Scale size={18} />
          <h3>Debt picture</h3>
        </div>
        <div className="metric-grid">
          <Metric label="Overall debt" value={formatCurrency(debtOverview.totalDebt)} tone={debtOverview.totalDebt ? "negative" : "positive"} />
          <Metric label="Credit card" value={formatCurrency(debtOverview.creditCardTotal)} tone={debtOverview.creditCardTotal ? "negative" : "positive"} />
          <Metric label="Apartment" value={formatCurrency(debtOverview.apartmentDebtTotal)} tone={debtOverview.apartmentDebtTotal ? "negative" : "positive"} />
        </div>
        <p className="panel-copy">
          Credit card purchases increase the card balance through their linked category. Paying the card only clears that balance and does not add another expense.
        </p>
      </section>
      <form className="entry-form debt-form" onSubmit={onAdd}>
        <label>
          Debt name
          <input name="name" placeholder={creditCardMode ? "Credit card" : "Personal loan"} required />
        </label>
        {creditCardMode ? (
          <>
            <label>
              Linked category
              <input name="linkedCategory" defaultValue="TC" placeholder="TC" />
            </label>
            <label>
              Statement cutoff day
              <input name="cutoffDay" inputMode="numeric" defaultValue="5" placeholder="5" />
            </label>
          </>
        ) : (
          <>
            <label>
              Current balance
              <input name="currentBalance" inputMode="decimal" placeholder="1200000" />
            </label>
            <label>
              Monthly payment
              <input name="monthlyPayment" inputMode="decimal" placeholder="400000" />
            </label>
            <label>
              Due date
              <input name="dueDate" type="date" />
            </label>
          </>
        )}
        <label className="wide">
          Notes
          <input name="notes" placeholder="Optional" />
        </label>
        <label className="checkbox-label">
          <input
            checked={creditCardMode}
            name="isCreditCard"
            onChange={(event) => setCreditCardMode(event.currentTarget.checked)}
            type="checkbox"
          />
          This is a credit card (balance floats with linked-category spending)
        </label>
        <button className="primary-button" type="submit">
          <Plus size={18} />
          Add {creditCardMode ? "credit card" : "debt"}
        </button>
      </form>

      {creditCards.map((debt) => (
        <CreditCardPanel
          accounts={accounts}
          debt={debt}
          key={debt.id}
          onPay={onPayCard}
          onRemove={onRemove}
          transactions={transactions}
        />
      ))}

      <DebtsTable debts={regularDebts} onPostPayment={onPostPayment} onRemove={onRemove} onUpdate={onUpdate} />
    </div>
  );
}

function CreditCardPanel({
  accounts,
  debt,
  onPay,
  onRemove,
  transactions,
}: {
  accounts: SavingsAccount[];
  debt: Debt;
  onPay: (id: string, fromAccountId?: string) => void;
  onRemove: (id: string) => void;
  transactions: Transaction[];
}) {
  const [fromAccountId, setFromAccountId] = useState("");
  const activity = buildCreditCardActivity(debt, transactions);
  const { balance, statement } = activity;

  return (
    <section className="panel credit-card-panel">
      <div className="panel-title">
        <CreditCard size={18} />
        <h3>{debt.name}</h3>
        <IconButton label="Delete card" onClick={() => onRemove(debt.id)} />
      </div>
      <div className="metric-grid">
        <Metric label="Current balance" value={formatCurrency(balance)} tone={balance > 0 ? "negative" : "positive"} />
        <Metric label="Charged to card" value={formatCurrency(activity.charged)} tone="negative" />
        <Metric label="Card payments" value={formatCurrency(activity.paid)} tone="positive" />
        <Metric
          label={statement.closed ? `Statement due (closed ${statement.cutoffDate})` : "Statement (cycle open)"}
          value={formatCurrency(statement.amountDue)}
          tone={statement.amountDue > 0 ? "negative" : "positive"}
        />
      </div>
      <p className="credit-card-hint">
        Every <strong>Gasto</strong> in category <strong>{debt.linkedCategory}</strong> adds here automatically. Paying the card reduces
        this card balance only; it is not posted as another expense.
      </p>
      <div className="card-activity-line">
        <span>{activity.chargeCount} charge{activity.chargeCount === 1 ? "" : "s"} linked</span>
        <span>Last charge: {activity.lastChargeDate || "None"}</span>
        <span>Cutoff day: {debt.cutoffDay || 1}</span>
      </div>
      <div className="credit-card-actions">
        <label>
          Pay from
          <select onChange={(event) => setFromAccountId(event.currentTarget.value)} value={fromAccountId}>
            <option value="">Don&apos;t deduct</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.bankName}
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary-button"
          disabled={balance <= 0}
          onClick={() => onPay(debt.id, fromAccountId || undefined)}
          type="button"
        >
          <CheckCircle2 size={18} />
          Pay {formatCurrency(balance)}
        </button>
      </div>
    </section>
  );
}

function VoiceTransactionEntry({
  onKeep,
  suggestions,
}: {
  onKeep: (draft: VoiceTransactionDraft) => void;
  suggestions: { categories: string[]; descriptions: string[]; subcategories: string[] };
}) {
  const [draft, setDraft] = useState<VoiceTransactionDraft | null>(null);
  const [message, setMessage] = useState("");
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<VoiceRecognitionSession | null>(null);

  const listen = () => {
    setDraft(null);
    setMessage("Listening: say Gasto or Ingreso, category, subcategory, description, then amount.");
    setListening(true);
    void startVoiceRecognition({
      contextualStrings: buildVoiceContext(suggestions.categories, suggestions.subcategories),
      onEnd: (transcript) => {
        setListening(false);
        recognitionRef.current = null;
        if (!transcript) return;
        const parsed = parseVoiceTransaction(transcript, suggestions.categories, suggestions.subcategories);
        if ("error" in parsed) setMessage(`${parsed.error} Heard: “${transcript}”`);
        else {
          setDraft(parsed);
          setMessage("Review the transaction before saving.");
        }
      },
      onError: (error) => setMessage(error),
      onTranscript: (transcript) => setMessage(`Heard: “${transcript}”`),
    })
      .then((session) => {
        recognitionRef.current = session;
      })
      .catch((error: unknown) => {
        setListening(false);
        setMessage(error instanceof Error ? error.message : "Voice input could not start.");
      });
  };

  return (
    <section className="panel voice-entry">
      <div className="panel-title">
        <Mic size={18} />
        <h3>Voice transaction</h3>
      </div>
      <div className="button-row">
        <button className="primary-button" disabled={listening || Boolean(draft)} onClick={listen} type="button">
          <Mic size={18} />
          {listening ? "Listening…" : "Start voice entry"}
        </button>
        {listening ? <button className="secondary-button" onClick={() => void recognitionRef.current?.stop()} type="button">Stop listening</button> : null}
      </div>
      {draft ? (
        <>
          <div className="voice-draft" aria-label="Voice transaction draft">
            <span>Draft</span>
            <p>{draft.gastoIngresoAhorro} · {draft.categoria} · {draft.subcategoria} · {draft.descripcion} · {formatCurrency(draft.monto)}</p>
          </div>
          <div className="button-row">
            <button className="primary-button" onClick={() => { onKeep(draft); setDraft(null); setMessage("Transaction saved."); }} type="button">Keep</button>
            <button className="secondary-button" onClick={listen} type="button">Re-do</button>
          </div>
        </>
      ) : null}
      {message ? <p className="panel-copy">{message}</p> : null}
    </section>
  );
}

function NotificationReviewQueue({
  onConfirm,
  onDismiss,
  onRefresh,
  reviews,
}: {
  onConfirm: (id: string, patch: Omit<Transaction, "id">) => void;
  onDismiss: (id: string) => void;
  onRefresh: () => Promise<void>;
  reviews: NotificationReview[];
}) {
  if (!reviews.length) {
    return (
      <section className="panel action-panel">
        <div className="panel-title">
          <ReceiptText size={18} />
          <h3>Notification review</h3>
        </div>
        <p className="panel-copy">No Lulo transactions are waiting for review.</p>
        {isNativeNotificationCaptureAvailable() ? <button className="secondary-button" onClick={() => void onRefresh()} type="button">Check for notifications</button> : null}
      </section>
    );
  }

  return (
    <section className="stack compact-stack">
      <Header title="Review notifications" subtitle="Confirm only the Lulo transactions you want to add." />
      {reviews.map((review) => (
        <section className="panel" key={review.id}>
          <div className="panel-title">
            <ReceiptText size={18} />
            <h3>{review.sourceApp}</h3>
          </div>
          <p className="panel-copy">{review.notificationTitle}</p>
          <p className="panel-copy">{review.notificationText}</p>
          <form
            className="entry-form transaction-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              onConfirm(review.id, {
                fecha: String(form.get("fecha") || todayIso()),
                gastoIngresoAhorro: String(form.get("tipo") || review.transaction.gastoIngresoAhorro) as TransactionType,
                categoria: normalizeLabel(form.get("categoria")),
                subcategoria: normalizeLabel(form.get("subcategoria")),
                descripcion: normalizeLabel(form.get("descripcion")),
                monto: toNumber(form.get("monto")),
              });
            }}
          >
            <label>Fecha<input defaultValue={review.transaction.fecha} name="fecha" required type="date" /></label>
            <label>Gasto/Ingreso<select defaultValue={review.transaction.gastoIngresoAhorro} name="tipo">{transactionEntryTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
            <label>Categoria<input name="categoria" placeholder="Choose during review" required /></label>
            <label>Subcategoria<input name="subcategoria" placeholder="Optional" /></label>
            <label>Descripcion<input name="descripcion" placeholder="Add your description" required /></label>
            <label>Monto<input defaultValue={review.transaction.monto} inputMode="decimal" name="monto" required /></label>
            <div className="button-row wide">
              <button className="primary-button" type="submit"><CheckCircle2 size={18} />Confirm transaction</button>
              <button className="secondary-button" onClick={() => onDismiss(review.id)} type="button"><Trash2 size={18} />Dismiss</button>
            </div>
          </form>
        </section>
      ))}
    </section>
  );
}

function appendPostedTransaction(state: FinanceState, transaction: Transaction, bankAccountId?: string) {
  const cardCategories = state.debts.filter(isCreditCard).map((debt) => debt.linkedCategory);
  const posted = postTransactionToBank(state.savingsAccounts, transaction, cardCategories, bankAccountId);
  return registerTransactionCategories({
    ...state,
    debts: applyTransactionToDebts(state.debts, posted.transaction),
    savingsAccounts: posted.savingsAccounts,
    transactions: [posted.transaction, ...state.transactions],
  }, [posted.transaction]);
}

function TransactionsView({
  accounts,
  onAdd,
  onConfirmNotification,
  onDismissNotification,
  onRefreshNotifications,
  onVoiceAdd,
  notificationReviews,
  onRemove,
  onUpdate,
  suggestions,
  transactions,
}: {
  accounts: SavingsAccount[];
  onAdd: (event: FormEvent<HTMLFormElement>, amount: number) => void;
  onConfirmNotification: (id: string, patch: Omit<Transaction, "id">) => void;
  onDismissNotification: (id: string) => void;
  onRefreshNotifications: () => Promise<void>;
  onVoiceAdd: (draft: VoiceTransactionDraft) => void;
  notificationReviews: NotificationReview[];
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Transaction>) => void;
  suggestions: {
    categories: string[];
    descriptions: string[];
    subcategories: string[];
  };
  transactions: Transaction[];
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [historyType, setHistoryType] = useState("");
  const [historyCategory, setHistoryCategory] = useState("");
  const [historySubcategory, setHistorySubcategory] = useState("");
  const filteredTransactions = useMemo(
    () => {
      if (!historyOpen) return [];
      const typeKey = normalizeLabel(historyType).toLowerCase();
      const categoryKey = normalizeLabel(historyCategory).toLowerCase();
      const subcategoryKey = normalizeLabel(historySubcategory).toLowerCase();

      return sortTransactions(filterTransactions(transactions, { dateFrom, dateTo }), "date-desc").filter((transaction) => {
        const matchesType = !typeKey || transaction.gastoIngresoAhorro.toLowerCase() === typeKey;
        const matchesCategory = !categoryKey || normalizeLabel(transaction.categoria).toLowerCase().includes(categoryKey);
        const matchesSubcategory = !subcategoryKey || normalizeLabel(transaction.subcategoria).toLowerCase().includes(subcategoryKey);
        return matchesType && matchesCategory && matchesSubcategory;
      });
    },
    [dateFrom, dateTo, historyCategory, historyOpen, historySubcategory, historyType, transactions],
  );

  return (
    <div className="stack">
      <NotificationReviewQueue
        onConfirm={onConfirmNotification}
        onDismiss={onDismissNotification}
        onRefresh={onRefreshNotifications}
        reviews={notificationReviews}
      />
      <VoiceTransactionEntry onKeep={onVoiceAdd} suggestions={suggestions} />
      <form className="entry-form transaction-form" onSubmit={(event) => {
        event.preventDefault();
        const amountInput = event.currentTarget.elements.namedItem("monto");
        if (!(amountInput instanceof HTMLInputElement)) return;
        const amount = parseTransactionAmount(amountInput.value);
        if (amount === null) {
          amountInput.setCustomValidity(transactionAmountError);
          amountInput.reportValidity();
          return;
        }
        const data = new FormData(event.currentTarget);
        const bank = event.currentTarget.elements.namedItem("bankAccountId");
        const category = normalizeLabel(data.get("categoria")).toLowerCase();
        if (data.get("tipo") === "Ingreso" && bank instanceof HTMLSelectElement && !bank.value &&
          !accounts.some((account) => normalizeLabel(account.bankName).toLowerCase() === category)) {
          bank.setCustomValidity("Choose the bank account that received this income.");
          bank.reportValidity();
          return;
        }
        onAdd(event, amount);
      }} onChange={(event) => {
        const bank = event.currentTarget.elements.namedItem("bankAccountId");
        if (bank instanceof HTMLSelectElement) bank.setCustomValidity("");
      }}>
        <label>
          Fecha
          <input defaultValue={todayIso()} name="fecha" type="date" required />
        </label>
        <label>
          Gasto/Ingreso
          <select name="tipo">
            {transactionEntryTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          Categoria
          <input list="category-options" name="categoria" placeholder="Personal" required />
        </label>
        <label>
          Subcategoria
          <input list="subcategory-options" name="subcategoria" placeholder="Comida" />
        </label>
        <label>
          Descripcion
          <input list="description-options" name="descripcion" placeholder="Lunch" required />
        </label>
        <label>
          Monto
          <input name="monto" inputMode="decimal" placeholder="25000" required onInput={(event) => event.currentTarget.setCustomValidity("")} />
        </label>
        {accounts.length > 1 ? (
          <label>
            Bank account
            <select defaultValue="" name="bankAccountId">
              <option value="">Automatic</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.bankName}</option>)}
            </select>
          </label>
        ) : null}
        <label className="checkbox-label transaction-keep">
          <input defaultChecked name="keepFastFields" type="checkbox" />
          Keep date, type, category
        </label>
        <button className="primary-button" type="submit">
          <Plus size={18} />
          Add row
        </button>
        <Datalist id="category-options" options={suggestions.categories} />
        <Datalist id="subcategory-options" options={suggestions.subcategories} />
        <Datalist id="description-options" options={suggestions.descriptions} />
      </form>

      <section className="transaction-history-launch">
        <button className="secondary-button" onClick={() => setHistoryOpen(true)} type="button">
          <ReceiptText size={18} />
          Transaction history
        </button>
        <span>{transactions.length} saved transactions</span>
      </section>

      {historyOpen ? (
        <div className="history-overlay" role="presentation">
          <section aria-label="Transaction history" className="history-dialog">
            <div className="history-header">
              <div>
                <h3>Transaction history</h3>
                <p>{filteredTransactions.length} of {transactions.length}</p>
              </div>
              <button aria-label="Close transaction history" className="history-close" onClick={() => setHistoryOpen(false)} type="button">
                <X size={18} />
              </button>
            </div>
            <form className="transaction-search">
              <div className="date-search">
                <label>
                  From
                  <input onChange={(event) => setDateFrom(event.currentTarget.value)} type="date" value={dateFrom} />
                </label>
                <label>
                  To
                  <input onChange={(event) => setDateTo(event.currentTarget.value)} type="date" value={dateTo} />
                </label>
              </div>
              <label>
                Type
                <select onChange={(event) => setHistoryType(event.currentTarget.value)} value={historyType}>
                  <option value="">All</option>
                  {transactionTypes.map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </label>
              <label>
                Category
                <input
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(event) => setHistoryCategory(event.currentTarget.value)}
                  placeholder="TC"
                  value={historyCategory}
                />
              </label>
              <label>
                Subcategory
                <input
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(event) => setHistorySubcategory(event.currentTarget.value)}
                  placeholder="Personal"
                  value={historySubcategory}
                />
              </label>
            </form>
            <TransactionsTable transactions={filteredTransactions} onRemove={onRemove} onUpdate={onUpdate} />
          </section>
        </div>
      ) : null}
    </div>
  );
}

function ReportsView({
  comparison,
  month,
  onMonthChange,
  onPeriodChange,
  period,
  report,
}: {
  comparison: ReportComparison;
  month: string;
  onMonthChange: (value: string) => void;
  onPeriodChange: (value: ReportPeriod) => void;
  period: ReportPeriod;
  report: ReportData;
}) {
  const flowData = [
    { name: "Ingreso", value: report.totals.income },
    { name: "Gasto", value: report.totals.expenses },
  ];

  return (
    <div className="stack">
      <Header eyebrow={null} title="Reports" />
      <form className="report-controls">
        <label>
          Period
          <select onChange={(event) => onPeriodChange(event.currentTarget.value as ReportPeriod)} value={period}>
            {reportPeriods.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Month inside period
          <input onChange={(event) => onMonthChange(event.currentTarget.value)} type="month" value={month} />
        </label>
        <div className="report-label">{report.label}</div>
      </form>

      <div className="metric-grid dashboard-summary">
        <Metric label="Income" value={formatCurrency(report.totals.income)} tone="positive" />
        <Metric label="Expenses" value={formatCurrency(report.totals.expenses)} tone="negative" />
        <Metric
          label="Net flow"
          value={formatCurrency(report.totals.netFlow)}
          tone={report.totals.netFlow >= 0 ? "positive" : "negative"}
        />
        <Metric label="Transactions" value={comparison.transactionCount.toString()} tone="neutral" />
      </div>

      <section className="panel report-review">
        <div className="panel-title">
          <Scale size={18} />
          <h3>Period review</h3>
        </div>
        <div className="period-review-summary">
          <Metric label="Transactions" value={comparison.transactionCount.toString()} tone="neutral" />
          <Metric label="Avg monthly expenses" value={formatCurrency(comparison.averageMonthlyExpenses)} tone="negative" />
          <Metric label="Debt payments" value={formatCurrency(comparison.debtPayments)} tone="neutral" />
        </div>
        <div className="insight-grid">
          <ReportInsight label="Top expense" value={comparison.topExpenseCategory ? `${comparison.topExpenseCategory.name} / ${formatCurrency(comparison.topExpenseCategory.value)}` : "No expenses"} />
          <ReportInsight label="Expenses vs previous" value={formatSignedCurrency(comparison.expenseChange)} tone={comparison.expenseChange <= 0 ? "positive" : "negative"} />
          <ReportInsight label="Income vs previous" value={formatSignedCurrency(comparison.incomeChange)} tone={comparison.incomeChange >= 0 ? "positive" : "negative"} />
          <ReportInsight label="Net flow vs previous" value={formatSignedCurrency(comparison.netFlowChange)} tone={comparison.netFlowChange >= 0 ? "positive" : "negative"} />
          <ReportInsight label="Compared with" value={comparison.previousLabel} />
        </div>
      </section>

      <div className="chart-grid">
        <ChartPanel title="Monthly trend" empty={report.filteredTransactions.length === 0}>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={report.monthlyTrend}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month" />
              <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
              <Tooltip formatter={(value) => formatCurrency(Number(value))} />
              <Legend />
              <Bar dataKey="income" fill="#57B981" name="Income" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expenses" fill="#EF4444" name="Expenses" radius={[6, 6, 0, 0]} />
              <Bar dataKey="netFlow" fill="#3B82F6" name="Net flow" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="Flow totals" empty={report.filteredTransactions.length === 0}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={flowData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" />
              <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
              <Tooltip formatter={(value) => formatCurrency(Number(value))} />
              <Bar dataKey="value" fill={chartGold} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="Expenses by category" empty={report.categoryExpenses.length === 0}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={report.categoryExpenses}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" />
              <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
              <Tooltip formatter={(value) => formatCurrency(Number(value))} />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {report.categoryExpenses.map((category) => (
                  <Cell key={category.name} fill={category.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      </div>

      <section className="panel">
        <div className="panel-title">
          <ReceiptText size={18} />
          <h3>Transactions in period</h3>
        </div>
        <ReportTransactionsTable transactions={report.filteredTransactions} />
      </section>
    </div>
  );
}

function FutureView({
  forecast,
  onAdd,
  onPostDebt,
  onPost,
  onRemove,
  onUpdate,
  recurringPayments,
  suggestions,
}: {
  forecast: ForecastData;
  onAdd: (event: FormEvent<HTMLFormElement>) => void;
  onPostDebt: (id: string) => void;
  onPost: (id: string) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<RecurringPayment>) => void;
  recurringPayments: RecurringPayment[];
  suggestions: {
    categories: string[];
    descriptions: string[];
    subcategories: string[];
  };
}) {
  const forecastData = [
    { name: "Starting", value: forecast.startingSavings },
    { name: "Income", value: forecast.recurringIncome },
    { name: "Expenses", value: forecast.recurringExpenses },
    { name: "Savings", value: forecast.recurringSavings },
    { name: "Debt", value: forecast.debtPayments },
    { name: "Projected", value: forecast.projectedEndBalance },
  ];

  return (
    <div className="stack">
      <Header eyebrow={null} title="Future" />
      <div className="metric-grid dashboard-summary">
        <Metric label="Starting balance" value={formatCurrency(forecast.startingSavings)} tone="positive" />
        <Metric label="Expected income" value={formatCurrency(forecast.recurringIncome)} tone="positive" />
        <Metric label="Expected outflow" value={formatCurrency(forecast.recurringExpenses + forecast.recurringSavings + forecast.debtPayments)} tone="negative" />
        <Metric
          label="Projected end"
          value={formatCurrency(forecast.projectedEndBalance)}
          tone={forecast.projectedEndBalance >= 0 ? "positive" : "negative"}
        />
      </div>

      <section className="panel">
        <div className="panel-title">
          <CalendarRange size={18} />
          <h3>This month's due list</h3>
        </div>
        <UpcomingPaymentsTable onPostDebt={onPostDebt} onPostRecurring={onPost} payments={forecast.upcomingPayments} />
      </section>

      <form className="entry-form recurring-form" onSubmit={onAdd}>
        <label>
          Name
          <input name="name" placeholder="Rent" required />
        </label>
        <label>
          Type
          <select name="type">
            {transactionTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          Category
          <input list="recurring-category-options" name="category" placeholder="Fixed expense" required />
        </label>
        <label>
          Amount
          <input name="amount" inputMode="decimal" placeholder="1000000" required />
        </label>
        <label>
          Due day
          <input max="31" min="1" name="dueDay" placeholder="1" type="number" />
        </label>
        <button className="primary-button" type="submit">
          <Plus size={18} />
          Add recurring
        </button>
        <Datalist id="recurring-category-options" options={suggestions.categories} />
      </form>

      <ChartPanel title="Monthly forecast" empty={forecast.activePayments.length === 0 && forecast.debtPayments === 0}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={forecastData}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" />
            <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
            <Tooltip formatter={(value) => formatCurrency(Number(value))} />
            <Bar dataKey="value" fill={chartGold} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      <ChartPanel title="Projected balance" empty={forecast.monthlyProjection.length === 0}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={forecast.monthlyProjection}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="month" />
            <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
            <Tooltip formatter={(value) => formatCurrency(Number(value))} />
            <Bar dataKey="projectedEndBalance" fill={chartColors[1]} name="Projected end" radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      <section className="panel">
        <div className="panel-title">
          <ArrowRight size={18} />
          <h3>Projection by month</h3>
        </div>
        <ForecastProjectionTable projection={forecast.monthlyProjection} />
      </section>

      <RecurringPaymentsTable payments={recurringPayments} onPost={onPost} onRemove={onRemove} onUpdate={onUpdate} />
    </div>
  );
}

function HealthView({ issues, onNavigate, state }: { issues: HealthIssue[]; onNavigate: NavigateFn; state: FinanceState }) {
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  const info = issues.filter((issue) => issue.severity === "info").length;
  const issueTarget = (issue: HealthIssue): [Section, CurrentSub | SettingsSub] => {
    if (issue.id.startsWith("transaction-")) return ["current", "transactions"];
    if (issue.id.startsWith("budget-")) return ["current", "budgets"];
    if (issue.id.startsWith("category-")) return ["settings", "health"];
    if (issue.id.startsWith("saving-")) return ["settings", "savings"];
    if (issue.id.startsWith("debt-")) return ["settings", "debts"];
    if (issue.id.startsWith("recurring-")) return ["future", "overview"];
    return ["settings", "health"];
  };

  return (
    <div className="stack">
      <Header title="Health" subtitle="Review data quality before it affects dashboards, reports, or forecasts." />
      <div className="metric-grid">
        <Metric label="Warnings" value={warnings.toString()} tone={warnings ? "negative" : "positive"} />
        <Metric label="Info" value={info.toString()} tone="neutral" />
        <Metric label="Transactions" value={state.transactions.length.toString()} tone="neutral" />
        <Metric label="Recurring" value={state.recurringPayments.length.toString()} tone="neutral" />
      </div>
      <section className="panel">
        <div className="panel-title">
          <AlertTriangle size={18} />
          <h3>Data checks</h3>
        </div>
        <p className="panel-copy">
          Category checks compare records against Current Month &gt; Categories. They are cleanup notes, not balance errors.
        </p>
        {issues.length ? (
          <div className="health-list">
            {issues.map((issue) => (
              <article className={`health-item ${issue.severity}`} key={issue.id}>
                <AlertTriangle size={18} />
                <div>
                  <strong>{issue.title}</strong>
                  <span>{issue.detail}</span>
                </div>
                <button className="secondary-button compact-action" onClick={() => onNavigate(...issueTarget(issue))} type="button">
                  Review
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state">No data health issues found.</div>
        )}
      </section>
    </div>
  );
}

function InstallView({
  canInstall,
  isOnline,
  isStandalone,
  onInstall,
  onOpenNotificationSettings,
  onRefreshNotificationCapture,
  notificationCaptureActive,
  serviceWorkerReady,
}: {
  canInstall: boolean;
  isOnline: boolean;
  isStandalone: boolean;
  onInstall: () => Promise<void>;
  onOpenNotificationSettings: () => Promise<void>;
  onRefreshNotificationCapture: () => Promise<void>;
  notificationCaptureActive: boolean;
  serviceWorkerReady: boolean;
}) {
  return (
    <div className="stack">
      <Header eyebrow={null} title="Install" subtitle="Phone app status for this device." />
      <div className="metric-grid">
        <Metric label="App mode" value={isStandalone ? "Installed" : "Browser"} tone={isStandalone ? "positive" : "neutral"} />
        <Metric label="Network" value={isOnline ? "Online" : "Offline"} tone={isOnline ? "positive" : "neutral"} />
        <Metric label="Offline shell" value={serviceWorkerReady ? "Ready" : "Preparing"} tone={serviceWorkerReady ? "positive" : "neutral"} />
        <Metric label="Storage" value="Local" tone="positive" />
      </div>

      <section className="panel action-panel">
        <div className="panel-title">
          <Smartphone size={18} />
          <h3>Phone install</h3>
        </div>
        {canInstall && !isStandalone ? (
          <button className="primary-button" onClick={onInstall} type="button">
            <Smartphone size={18} />
            Install app
          </button>
        ) : (
          <button className="secondary-button" disabled type="button">
            <CheckCircle2 size={18} />
            {isStandalone ? "Installed" : "Install from browser menu"}
          </button>
        )}
      </section>
      <section className="panel action-panel">
        <div className="panel-title">
          <ReceiptText size={18} />
          <h3>Lulo notification capture</h3>
        </div>
        <p className="panel-copy">
          {isNativeNotificationCaptureAvailable()
            ? notificationCaptureActive
              ? "Active. PACO Money keeps only approved Lulo transaction notifications for review."
              : "Turn on Android notification access to capture approved Lulo transactions for review."
            : "Available in the installed Android app only."}
        </p>
        {isNativeNotificationCaptureAvailable() ? (
          <div className="button-row">
            <button className="primary-button" onClick={() => void onOpenNotificationSettings()} type="button">
              <Smartphone size={18} />
              {notificationCaptureActive ? "Manage access" : "Allow notification access"}
            </button>
            <button className="secondary-button" onClick={() => void onRefreshNotificationCapture()} type="button">Refresh status</button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function BackupView({
  backupMeta,
  importSummary,
  onClearData,
  onCsvExport,
  onCsvImport,
  onExport,
  onImport,
  onLoadSampleData,
  state,
}: {
  backupMeta: BackupMeta;
  importSummary: string;
  onClearData: () => void;
  onCsvExport: (kind: CsvKind) => void;
  onCsvImport: (event: ChangeEvent<HTMLInputElement>, kind: CsvKind) => void;
  onExport: () => void;
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onLoadSampleData: () => void;
  state: FinanceState;
}) {
  const recordTotal = totalFinanceRecords(state);
  const hasBackup = Boolean(backupMeta.lastExportAt);

  return (
    <div className="stack">
      <Header title="Backup" subtitle="Keep a local copy of the records you enter." />
      <section className="panel backup-confidence">
        <div className="panel-title">
          <CheckCircle2 size={18} />
          <h3>Backup confidence</h3>
        </div>
        <div className="metric-grid compact-metrics">
          <Metric label="Local records" value={recordTotal.toString()} tone={recordTotal ? "positive" : "neutral"} />
          <Metric label="Last JSON backup" value={formatDateTime(backupMeta.lastExportAt)} tone={hasBackup ? "positive" : "negative"} />
          <Metric label="Restore mode" value="Replace local data" tone="neutral" />
          <Metric label="CSV import" value="Append + skip duplicates" tone="positive" />
        </div>
        <div className="backup-checklist">
          <span className={hasBackup ? "complete" : "attention"}>
            {hasBackup ? "JSON backup downloaded on this device" : "Download a JSON backup before changing phone/browser data"}
          </span>
          <span>JSON restore asks before replacing current local data</span>
          <span>CSV imports append rows and skip duplicates where possible</span>
        </div>
      </section>
      <div className="backup-grid">
        <section className="panel action-panel">
          <div className="panel-title">
            <Download size={18} />
            <h3>Export</h3>
          </div>
          <button className="primary-button" onClick={onExport} type="button">
            <Download size={18} />
            Download JSON
          </button>
          <div className="button-row">
            <button className="secondary-button" onClick={() => onCsvExport("transactions")} type="button">
              Transactions CSV
            </button>
            <button className="secondary-button" onClick={() => onCsvExport("budgets")} type="button">
              Budgets CSV
            </button>
            <button className="secondary-button" onClick={() => onCsvExport("categories")} type="button">
              Categories CSV
            </button>
            <button className="secondary-button" onClick={() => onCsvExport("savings")} type="button">
              Bank Balance CSV
            </button>
            <button className="secondary-button" onClick={() => onCsvExport("debts")} type="button">
              Debts CSV
            </button>
            <button className="secondary-button" onClick={() => onCsvExport("recurring")} type="button">
              Recurring CSV
            </button>
          </div>
        </section>
        <section className="panel action-panel">
          <div className="panel-title">
            <Upload size={18} />
            <h3>Import</h3>
          </div>
          <label className="file-button">
            <Upload size={18} />
            Restore JSON
            <input accept="application/json" onChange={onImport} type="file" />
          </label>
          <div className="button-row">
            <label className="file-button compact">
              Transactions CSV
              <input accept=".csv,text/csv" onChange={(event) => onCsvImport(event, "transactions")} type="file" />
            </label>
            <label className="file-button compact">
              Budgets CSV
              <input accept=".csv,text/csv" onChange={(event) => onCsvImport(event, "budgets")} type="file" />
            </label>
            <label className="file-button compact">
              Categories CSV
              <input accept=".csv,text/csv" onChange={(event) => onCsvImport(event, "categories")} type="file" />
            </label>
            <label className="file-button compact">
              Bank Balance CSV
              <input accept=".csv,text/csv" onChange={(event) => onCsvImport(event, "savings")} type="file" />
            </label>
            <label className="file-button compact">
              Debts CSV
              <input accept=".csv,text/csv" onChange={(event) => onCsvImport(event, "debts")} type="file" />
            </label>
            <label className="file-button compact">
              Recurring CSV
              <input accept=".csv,text/csv" onChange={(event) => onCsvImport(event, "recurring")} type="file" />
            </label>
          </div>
        </section>
      </div>
      <section className="panel action-panel">
        <div className="panel-title">
          <Trash2 size={18} />
          <h3>Utilities</h3>
        </div>
        <div className="button-row">
          <button className="secondary-button" onClick={onLoadSampleData} type="button">
            Load sample data
          </button>
          <button className="danger-button" onClick={onClearData} type="button">
            Clear local data
          </button>
        </div>
      </section>
      {importSummary ? <div className="import-summary">{importSummary}</div> : null}
      <div className="metric-grid">
        <Metric label="Bank balances" value={state.savingsAccounts.length.toString()} tone="neutral" />
        <Metric label="Debts" value={state.debts.length.toString()} tone="negative" />
        <Metric label="Transactions" value={state.transactions.length.toString()} tone="positive" />
        <Metric label="Budgets" value={state.budgets.length.toString()} tone="neutral" />
        <Metric label="Categories" value={state.categories.length.toString()} tone="neutral" />
      </div>
    </div>
  );
}

function Datalist({ id, options }: { id: string; options: string[] }) {
  if (!options.length) return null;

  return (
    <datalist id={id}>
      {options.map((option) => (
        <option key={option} value={option} />
      ))}
    </datalist>
  );
}

function Header({ eyebrow = null, title }: { eyebrow?: string | null; subtitle?: string; title: string }) {
  return (
    <header className="section-header">
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h2>{title}</h2>
    </header>
  );
}

function Metric({ label, tone, value }: { label: string; tone: "positive" | "negative" | "neutral"; value: string }) {
  return (
    <article className={`metric ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function ReportInsight({
  label,
  tone = "neutral",
  value,
}: {
  label: string;
  tone?: "positive" | "negative" | "neutral";
  value: string;
}) {
  return (
    <article className={`report-insight ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function ChartPanel({ children, empty, title }: { children: React.ReactNode; empty: boolean; title: string }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <BarChart3 size={18} />
        <h3>{title}</h3>
      </div>
      {empty ? <div className="empty-state">Add records to see this chart.</div> : children}
    </section>
  );
}

function BudgetsTable({
  budgets,
  onRemove,
  onUpdate,
}: {
  budgets: Budget[];
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Budget>) => void;
}) {
  if (!budgets.length) return <EmptyTable message="No budgets yet." />;
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Category</th>
          <th>Monthly limit</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {budgets.map((budget) => (
          <tr key={budget.id}>
            <td>
              <input
                className="table-input"
                defaultValue={budget.category}
                onBlur={(event) => onUpdate(budget.id, { category: normalizeLabel(event.currentTarget.value) || budget.category })}
              />
            </td>
            <td>
              <input
                className="table-input number"
                defaultValue={budget.monthlyLimit}
                inputMode="decimal"
                onBlur={(event) => onUpdate(budget.id, { monthlyLimit: toNumber(event.currentTarget.value) })}
              />
            </td>
            <td>
              <IconButton label="Delete budget" onClick={() => onRemove(budget.id)} />
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function SavingsTable({
  accounts,
  onRemove,
  onUpdate,
}: {
  accounts: SavingsAccount[];
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<SavingsAccount>) => void;
}) {
  if (!accounts.length) return <EmptyTable message="No bank balances yet." />;
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Bank</th>
          <th>Balance</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {accounts.map((account) => (
          <tr key={account.id}>
            <td>
              <input
                className="table-input"
                defaultValue={account.bankName}
                onBlur={(event) => onUpdate(account.id, { bankName: normalizeLabel(event.currentTarget.value) || account.bankName })}
              />
            </td>
            <td>
              <input
                className="table-input number"
                defaultValue={account.balance}
                inputMode="decimal"
                onBlur={(event) => onUpdate(account.id, { balance: toNumber(event.currentTarget.value) })}
              />
            </td>
            <td>
              <IconButton label="Delete bank" onClick={() => onRemove(account.id)} />
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function DebtsTable({
  debts,
  onPostPayment,
  onRemove,
  onUpdate,
}: {
  debts: Debt[];
  onPostPayment: (id: string) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Debt>) => void;
}) {
  if (!debts.length) return <EmptyTable message="No debts yet." />;
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Name</th>
          <th>Current balance</th>
          <th>Monthly payment</th>
          <th>After next</th>
          <th>Months left</th>
          <th>Due date</th>
          <th>Notes</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {debts.map((debt) => (
          <tr key={debt.id}>
            <td>
              <input
                className="table-input"
                defaultValue={debt.name}
                onBlur={(event) => onUpdate(debt.id, { name: normalizeLabel(event.currentTarget.value) || debt.name })}
              />
            </td>
            <td>
              <input
                className="table-input number"
                defaultValue={debt.currentBalance}
                inputMode="decimal"
                onBlur={(event) => onUpdate(debt.id, { currentBalance: toNumber(event.currentTarget.value) })}
              />
            </td>
            <td>
              <input
                className="table-input number"
                defaultValue={debt.monthlyPayment}
                inputMode="decimal"
                onBlur={(event) => onUpdate(debt.id, { monthlyPayment: toNumber(event.currentTarget.value) })}
              />
            </td>
            <td>{formatCurrency(Math.max(0, debt.currentBalance - Math.max(0, debt.monthlyPayment)))}</td>
            <td>{formatPayoffMonths(debtPayoffMonths(debt))}</td>
            <td>
              <input
                className="table-input"
                defaultValue={debt.dueDate}
                onBlur={(event) => onUpdate(debt.id, { dueDate: event.currentTarget.value })}
                type="date"
              />
            </td>
            <td>
              <input
                className="table-input"
                defaultValue={debt.notes}
                onBlur={(event) => onUpdate(debt.id, { notes: normalizeLabel(event.currentTarget.value) })}
              />
            </td>
            <td>
              <div className="table-actions">
                <PostButton disabled={debt.monthlyPayment <= 0 || debt.currentBalance <= 0} label="Post debt payment" onClick={() => onPostPayment(debt.id)} />
                <IconButton label="Delete debt" onClick={() => onRemove(debt.id)} />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function TransactionsTable({
  onRemove,
  onUpdate,
  transactions,
}: {
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Transaction>) => void;
  transactions: Transaction[];
}) {
  if (!transactions.length) return <EmptyTable message="No transactions yet." />;
  return (
    <DataTable>
      <thead>
        <tr>
          <th>fecha</th>
          <th>gasto/ingreso/Ahorro</th>
          <th>Categoria</th>
          <th>Subcategoria</th>
          <th>descripcion</th>
          <th>monto</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {transactions.map((transaction) => (
          <tr key={transaction.id}>
            <td>
              <input
                className="table-input"
                defaultValue={transaction.fecha}
                onBlur={(event) => onUpdate(transaction.id, { fecha: event.currentTarget.value })}
                type="date"
              />
            </td>
            <td>
              <select
                className="table-input"
                defaultValue={transaction.gastoIngresoAhorro}
                onChange={(event) =>
                  onUpdate(transaction.id, { gastoIngresoAhorro: event.currentTarget.value as TransactionType })
                }
              >
                {transactionTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </td>
            <td>
              <input
                aria-label="Transaction category"
                autoComplete="off"
                autoCorrect="off"
                className="table-input"
                defaultValue={transaction.categoria}
                spellCheck={false}
                onBlur={(event) =>
                  onUpdate(transaction.id, { categoria: normalizeLabel(event.currentTarget.value) || transaction.categoria })
                }
              />
            </td>
            <td>
              <input
                className="table-input"
                defaultValue={transaction.subcategoria}
                onBlur={(event) => onUpdate(transaction.id, { subcategoria: normalizeLabel(event.currentTarget.value) })}
              />
            </td>
            <td>
              <input
                className="table-input description"
                defaultValue={transaction.descripcion}
                onBlur={(event) =>
                  onUpdate(transaction.id, { descripcion: normalizeLabel(event.currentTarget.value) || transaction.descripcion })
                }
              />
            </td>
            <td>
              <EditableTransactionAmount
                amount={transaction.monto}
                onSave={(monto) => onUpdate(transaction.id, { monto })}
              />
            </td>
            <td>
              <IconButton label="Delete transaction" onClick={() => onRemove(transaction.id)} />
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function EditableTransactionAmount({ amount, onSave }: { amount: number; onSave: (amount: number) => void }) {
  const [invalid, setInvalid] = useState(false);
  return (
    <>
      <input
        aria-invalid={invalid || undefined}
        aria-label="Transaction amount"
        className="table-input number transaction-amount-input"
        defaultValue={amount}
        inputMode="decimal"
        onBlur={(event) => {
          const value = parseTransactionAmount(event.currentTarget.value);
          setInvalid(value === null);
          if (value !== null && value !== amount) onSave(value);
        }}
      />
      {invalid ? <small role="alert">{transactionAmountError}</small> : null}
    </>
  );
}

function ReportTransactionsTable({ transactions }: { transactions: Transaction[] }) {
  if (!transactions.length) return <EmptyTable message="No transactions found for this period." />;

  return (
    <DataTable>
      <thead>
        <tr>
          <th>fecha</th>
          <th>gasto/ingreso/Ahorro</th>
          <th>Categoria</th>
          <th>Subcategoria</th>
          <th>descripcion</th>
          <th>monto</th>
        </tr>
      </thead>
      <tbody>
        {transactions.map((transaction) => (
          <tr key={transaction.id}>
            <td>{transaction.fecha}</td>
            <td>{transaction.gastoIngresoAhorro}</td>
            <td>{transaction.categoria}</td>
            <td>{transaction.subcategoria || "-"}</td>
            <td>{transaction.descripcion}</td>
            <td>{formatCurrency(transaction.monto)}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function ForecastProjectionTable({ projection }: { projection: ForecastData["monthlyProjection"] }) {
  if (!projection.length) return <EmptyTable message="No projection yet." />;

  return (
    <DataTable>
      <thead>
        <tr>
          <th>Month</th>
          <th>Start</th>
          <th>Income</th>
          <th>Outflow</th>
          <th>Projected end</th>
        </tr>
      </thead>
      <tbody>
        {projection.map((row) => (
          <tr key={row.month}>
            <td>{row.month}</td>
            <td>{formatCurrency(row.startingBalance)}</td>
            <td>{formatCurrency(row.income)}</td>
            <td>{formatCurrency(row.expenses + row.savings + row.debtPayments)}</td>
            <td>{formatCurrency(row.projectedEndBalance)}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function UpcomingPaymentsTable({
  onPostDebt,
  onPostRecurring,
  payments,
}: {
  onPostDebt: (id: string) => void;
  onPostRecurring: (id: string) => void;
  payments: ForecastData["upcomingPayments"];
}) {
  if (!payments.length) return <EmptyTable message="No upcoming payments yet." />;

  return (
    <DataTable>
      <thead>
        <tr>
          <th>Due</th>
          <th>Name</th>
          <th>Type</th>
          <th>Category</th>
          <th>Amount</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {payments.map((payment) => (
          <tr key={payment.id}>
            <td>{payment.dueDate || "-"}</td>
            <td>{payment.name}</td>
            <td>{payment.type}</td>
            <td>{payment.category}</td>
            <td>{formatCurrency(payment.amount)}</td>
            <td>
              <PostButton
                label={payment.kind === "debt" ? "Post debt payment" : "Post recurring payment"}
                onClick={() => (payment.kind === "debt" ? onPostDebt(payment.sourceId) : onPostRecurring(payment.sourceId))}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function RecurringPaymentsTable({
  onPost,
  onRemove,
  onUpdate,
  payments,
}: {
  onPost: (id: string) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<RecurringPayment>) => void;
  payments: RecurringPayment[];
}) {
  if (!payments.length) return <EmptyTable message="No recurring payments yet." />;

  return (
    <DataTable>
      <thead>
        <tr>
          <th>Active</th>
          <th>Name</th>
          <th>Type</th>
          <th>Category</th>
          <th>Amount</th>
          <th>Due day</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {payments.map((payment) => (
          <tr key={payment.id}>
            <td>
              <input
                checked={payment.active}
                className="table-checkbox"
                onChange={(event) => onUpdate(payment.id, { active: event.currentTarget.checked })}
                type="checkbox"
              />
            </td>
            <td>
              <input
                className="table-input"
                defaultValue={payment.name}
                onBlur={(event) => onUpdate(payment.id, { name: normalizeLabel(event.currentTarget.value) || payment.name })}
              />
            </td>
            <td>
              <select
                className="table-input"
                defaultValue={payment.type}
                onChange={(event) => onUpdate(payment.id, { type: event.currentTarget.value as TransactionType })}
              >
                {transactionTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </td>
            <td>
              <input
                className="table-input"
                defaultValue={payment.category}
                onBlur={(event) => onUpdate(payment.id, { category: normalizeLabel(event.currentTarget.value) || payment.category })}
              />
            </td>
            <td>
              <input
                className="table-input number"
                defaultValue={payment.amount}
                inputMode="decimal"
                onBlur={(event) => onUpdate(payment.id, { amount: toNumber(event.currentTarget.value) })}
              />
            </td>
            <td>
              <input
                className="table-input number"
                defaultValue={payment.dueDay}
                max="31"
                min="1"
                onBlur={(event) => onUpdate(payment.id, { dueDay: clampDueDay(toNumber(event.currentTarget.value)) })}
                type="number"
              />
            </td>
            <td>
              <div className="table-actions">
                <PostButton label="Post as transaction" onClick={() => onPost(payment.id)} />
                <IconButton label="Delete recurring payment" onClick={() => onRemove(payment.id)} />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function DataTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="table-shell">
      <div className="table-scroll-hint">Swipe table sideways</div>
      <div className="table-wrap">
        <table>{children}</table>
      </div>
    </div>
  );
}

function EmptyTable({ message }: { message: string }) {
  return <div className="empty-state">{message}</div>;
}

function IconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button aria-label={label} className="icon-button" onClick={onClick} title={label} type="button">
      <Trash2 size={16} />
    </button>
  );
}

function PostButton({ disabled = false, label, onClick }: { disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <button aria-label={label} className="icon-button post-button" disabled={disabled} onClick={onClick} title={label} type="button">
      <Plus size={16} />
    </button>
  );
}
