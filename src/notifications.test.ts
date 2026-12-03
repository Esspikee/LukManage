import { afterEach, describe, expect, it, vi } from "vitest";
import { parseLuloNotification } from "./notifications";

const base = { id: "n1", receivedAt: "2026-10-26T15:51:00.000Z", sourceApp: "Lulo" };

describe("parseLuloNotification", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("auto-posts a successful outgoing Bre-B transfer as a Personal expense", () => {
    expect(parseLuloNotification({ ...base, title: "¡Envío con Bre-B exitoso! 💸", text: "$20,000 a un destinatario." })).toMatchObject({
      autoPost: true,
      kind: "breb-sent",
      transaction: { gastoIngresoAhorro: "Gasto", monto: 20000, categoria: "Personal", subcategoria: "Efectivo", descripcion: "Breb" },
    });
  });

  it("auto-posts an incoming Bre-B transfer as Personal income", () => {
    const incoming = parseLuloNotification({ ...base, title: "¡Recibiste plata por Bre-B!", text: "$20,000 de un remitente." });
    expect(incoming).toMatchObject({
      autoPost: true,
      kind: "breb-received",
      transaction: { gastoIngresoAhorro: "Ingreso", monto: 20000, categoria: "Personal", subcategoria: "Efectivo", descripcion: "Breb" },
    });
  });

  it("recognizes another credit-card purchase without filling a category or merchant", () => {
    vi.stubEnv("VITE_LULO_CARD_ENDING", "4321");
    expect(parseLuloNotification({ ...base, title: "Compra realizada", text: "$34,600 en a merchant con tu tarjeta de crédito • 1234." })).toMatchObject({
      kind: "credit-card-purchase", transaction: { gastoIngresoAhorro: "Gasto", monto: 34600, categoria: "", descripcion: "" },
    });
  });

  it("prefills TC for purchases made with the configured card", () => {
    vi.stubEnv("VITE_LULO_CARD_ENDING", "4321");
    expect(parseLuloNotification({ ...base, title: "Compra realizada", text: "$34,600 en a merchant con tu tarjeta de crédito 4321." })).toMatchObject({
      kind: "credit-card-purchase", transaction: { gastoIngresoAhorro: "Gasto", monto: 34600, categoria: "TC", descripcion: "" },
    });
  });

  it("auto-posts Uber credit-card purchases as transport", () => {
    expect(parseLuloNotification({ ...base, title: "Compra realizada", text: "$34,600 en UBER con tu tarjeta de crédito 4321." })).toMatchObject({
      autoPost: true,
      automationRule: "uber-transport",
      transaction: {
        gastoIngresoAhorro: "Gasto",
        categoria: "TC",
        subcategoria: "Transporte",
        descripcion: "UBER",
        monto: 34600,
      },
    });
  });

  it("auto-posts Spotify credit-card purchases with the subscription description", () => {
    expect(parseLuloNotification({
      ...base,
      title: "Compra realizada",
      text: "$16,900 en SPOTIFY con tu tarjeta de crédito.",
    })).toMatchObject({
      autoPost: true,
      kind: "credit-card-purchase",
      transaction: { gastoIngresoAhorro: "Gasto", monto: 16900, categoria: "TC", subcategoria: "Personal", descripcion: "Suscripcion" },
    });
  });

  it("rejects promotions and incomplete notifications", () => {
    expect(parseLuloNotification({ ...base, title: "¡Haz un envío con Bre-B!", text: "Gana $20,000 con tu primer envío." })).toBeNull();
    expect(parseLuloNotification({ ...base, title: "Aprovecha una oferta", text: "$20,000 de descuento" })).toBeNull();
    expect(parseLuloNotification({ ...base, title: "Compra realizada", text: "Revisa tu tarjeta de crédito" })).toBeNull();
  });

  it("auto-posts only matching Amazon credit-card purchase notifications", () => {
    expect(parseLuloNotification({
      ...base, title: "Compra realizada", text: "$48,000 en Amazon.com con tu tarjeta de crédito.",
    })).toMatchObject({
      autoPost: true,
      kind: "credit-card-purchase",
      transaction: { gastoIngresoAhorro: "Gasto", monto: 48000, categoria: "TC", subcategoria: "Personal", descripcion: "Amazon" },
    });
    expect(parseLuloNotification({
      ...base, title: "Compra realizada", text: "$48,000 en AMAZONIA con tu tarjeta de crédito.",
    })?.autoPost).toBeUndefined();
    expect(parseLuloNotification({
      ...base, title: "Oferta de Amazon", text: "Ahorra $48,000 con tu tarjeta de crédito.",
    })).toBeNull();
  });
});
