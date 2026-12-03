export type TransactionType = "Gasto" | "Ingreso" | "Ahorro";

export type Transaction = {
  id: string;
  fecha: string;
  gastoIngresoAhorro: TransactionType;
  categoria: string;
  subcategoria: string;
  descripcion: string;
  monto: number;
  bankBalanceImpact?: { accountId: string; amount: number };
  // Set only for notification-captured credit-card purchases. This lets the
  // user choose any expense category while still linking the charge to a card.
  creditCardDebtId?: string;
};

export type SavingsAccount = {
  id: string;
  bankName: string;
  balance: number;
};

export type CardPayment = {
  id: string;
  date: string;
  amount: number;
  fromAccountId?: string;
};

export type Debt = {
  id: string;
  name: string;
  currentBalance: number;
  monthlyPayment: number;
  dueDate: string;
  notes: string;
  // Credit-card mode: when isCreditCard is true, the balance is DERIVED from
  // linked-category expenses minus payments (currentBalance is ignored for
  // display). Optional so existing debts and JSON backups stay valid.
  isCreditCard?: boolean;
  linkedCategory?: string;
  cutoffDay?: number;
  payments?: CardPayment[];
};

export type RecurringPayment = {
  id: string;
  name: string;
  type: TransactionType;
  category: string;
  amount: number;
  dueDay: number;
  active: boolean;
};

export type Budget = {
  id: string;
  category: string;
  monthlyLimit: number;
};

export type Category = {
  id: string;
  name: string;
  type: TransactionType;
  color: string;
};

export type NotificationReviewKind = "breb-sent" | "breb-received" | "credit-card-purchase";

export type NotificationReview = {
  id: string;
  kind: NotificationReviewKind;
  nativeId: string;
  notificationText: string;
  notificationTitle: string;
  receivedAt: string;
  sourceApp: string;
  transaction: Omit<Transaction, "id">;
};

export type FinanceState = {
  budgets: Budget[];
  categories: Category[];
  recurringPayments: RecurringPayment[];
  savingsAccounts: SavingsAccount[];
  debts: Debt[];
  notificationReviews: NotificationReview[];
  // Native notification IDs already posted or queued, including resolved reviews.
  processedNotificationIds?: string[];
  transactions: Transaction[];
};
