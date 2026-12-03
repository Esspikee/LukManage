import { Capacitor, registerPlugin } from "@capacitor/core";
import { normalizeLabel } from "./format";
import type { NotificationReviewKind, TransactionType } from "./types";

export type CapturedNotification = {
  id: string;
  receivedAt: string;
  sourceApp: string;
  text: string;
  title: string;
};

export type ParsedNotification = {
  autoPost?: boolean;
  automationRule?: string;
  kind: NotificationReviewKind;
  transaction: {
    categoria: string;
    descripcion: string;
    fecha: string;
    gastoIngresoAhorro: TransactionType;
    monto: number;
    subcategoria: string;
  };
};

type LuloNotificationPlugin = {
  acknowledge(options: { ids: string[] }): Promise<void>;
  getPending(): Promise<{ notifications: CapturedNotification[] }>;
  getStatus(): Promise<{ enabled: boolean }>;
  openAccessSettings(): Promise<void>;
};

const nativePlugin = registerPlugin<LuloNotificationPlugin>("LuloNotificationCapture");

const creditCardRules = [
  { keyword: /\buber\b/i, id: "uber-transport", subcategoria: "Transporte", descripcion: "UBER" },
  { keyword: /\bamazon\b/i, id: "amazon-personal", subcategoria: "Personal", descripcion: "Amazon" },
  { keyword: /\bspotify\b/i, id: "spotify-personal", subcategoria: "Personal", descripcion: "Suscripcion" },
];

export function isNativeNotificationCaptureAvailable() {
  return Capacitor.isNativePlatform();
}

export async function capturedNotifications() {
  if (!isNativeNotificationCaptureAvailable()) return [];
  return (await nativePlugin.getPending()).notifications;
}

export async function acknowledgeCapturedNotifications(ids: string[]) {
  if (!isNativeNotificationCaptureAvailable() || !ids.length) return;
  await nativePlugin.acknowledge({ ids });
}

export async function notificationCaptureEnabled() {
  if (!isNativeNotificationCaptureAvailable()) return false;
  return (await nativePlugin.getStatus()).enabled;
}

export async function openNotificationCaptureSettings() {
  if (!isNativeNotificationCaptureAvailable()) return;
  await nativePlugin.openAccessSettings();
}

export function parseLuloNotification(notification: CapturedNotification): ParsedNotification | null {
  const title = normalized(notification.title);
  const text = normalizeLabel(notification.text);
  const amount = copAmount(text);
  if (!amount) return null;

  const outgoing = title === "envio con bre-b exitoso";
  if (outgoing || title === "recibiste plata por bre-b") {
    const transfer = draft(
      outgoing ? "breb-sent" : "breb-received",
      outgoing ? "Gasto" : "Ingreso",
      amount,
      notification.receivedAt,
      "Personal",
    );
    return {
      ...transfer,
      autoPost: true,
      automationRule: outgoing ? "breb-sent-personal" : "breb-received-personal",
      transaction: { ...transfer.transaction, subcategoria: "Efectivo", descripcion: "Breb" },
    };
  }
  if (title === "compra realizada" && normalized(text).includes("tarjeta de credito")) {
    const cardEnding = import.meta.env.VITE_LULO_CARD_ENDING;
    const purchase = draft(
      "credit-card-purchase",
      "Gasto",
      amount,
      notification.receivedAt,
      cardEnding && /^\d{4}$/.test(cardEnding) && hasCardEnding(text, cardEnding) ? "TC" : "",
    );
    const rule = creditCardRules.find(({ keyword }) => keyword.test(text));
    if (rule) {
      return {
        ...purchase,
        autoPost: true,
        automationRule: rule.id,
        transaction: {
          ...purchase.transaction,
          categoria: "TC",
          subcategoria: rule.subcategoria,
          descripcion: rule.descripcion,
        },
      };
    }
    return purchase;
  }
  return null;
}

function draft(
  kind: NotificationReviewKind,
  type: TransactionType,
  amount: number,
  receivedAt: string,
  categoria = "",
): ParsedNotification {
  return {
    kind,
    transaction: {
      categoria,
      descripcion: "",
      fecha: receivedAt.slice(0, 10),
      gastoIngresoAhorro: type,
      monto: amount,
      subcategoria: "",
    },
  };
}

function hasCardEnding(text: string, ending: string) {
  return new RegExp(`\\b${ending}\\b`).test(normalized(text));
}

function copAmount(text: string) {
  const match = text.match(/\$\s*([\d.,]+)/);
  if (!match) return 0;
  // Lulo's notifications use comma thousands separators for whole COP values.
  const digits = match[1].replace(/\D/g, "");
  return Number(digits) || 0;
}

function normalized(value: string) {
  return normalizeLabel(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
