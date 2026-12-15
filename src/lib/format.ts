const SUPPORTED_CURRENCIES: Set<string> | null = (() => {
  try {
    const fn = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
      .supportedValuesOf;
    if (typeof fn === "function") {
      return new Set(fn("currency").map((c) => c.toUpperCase()));
    }
  } catch {
    // ignore if unsupported in runtime
  }
  return null;
})();

export function normalizeCurrencyCode(
  raw: unknown,
  fallbackSymbol?: string
): string {
  const defaultCode =
    fallbackSymbol && /\.(NS|BO)$/i.test(fallbackSymbol.trim()) ? "INR" : "USD";
  if (typeof raw !== "string") return defaultCode;
  const candidate = raw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(candidate)) return defaultCode;
  if (SUPPORTED_CURRENCIES && !SUPPORTED_CURRENCIES.has(candidate)) {
    return defaultCode;
  }
  try {
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: candidate,
    }).format(0);
    return candidate;
  } catch {
    return defaultCode;
  }
}

export function getCurrencySymbol(currency = "USD"): string {
  const code = normalizeCurrencyCode(currency);
  switch (code) {
    case "INR":
      return "₹";
    case "EUR":
      return "€";
    case "GBP":
      return "£";
    case "JPY":
      return "¥";
    case "USD":
      return "$";
    default: {
      try {
        const part = new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: code,
        })
          .formatToParts(0)
          .find((p) => p.type === "currency")?.value;
        if (part && part !== "$") return part;
      } catch {
        // fallback below
      }
      return `${code} `;
    }
  }
}

export function formatCurrency(value: number, currency = "USD"): string {
  const code = normalizeCurrencyCode(currency);
  const locale = code === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toFixed(0);
}

export function formatMarketCap(value: number, currency = "USD"): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  const code = normalizeCurrencyCode(currency);
  if (code === "INR") {
    const crores = value / 1e7;
    if (crores >= 100_000) {
      return `₹${(crores / 100_000).toFixed(2)} L Cr`;
    }
    return `₹${Math.round(crores).toLocaleString("en-IN")} Cr`;
  }
  return `${getCurrencySymbol(code)}${formatCompactNumber(value)}`;
}

export function formatSignedPct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatSignedCurrency(
  value: number,
  currency = "USD"
): string {
  const code = normalizeCurrencyCode(currency);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${formatCurrency(Math.abs(value), code)}`;
}

export function extractApiErrorMessage(
  payload: unknown,
  fallback: string
): string {
  if (!payload || typeof payload !== "object") return fallback;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.error === "string" && obj.error.trim()) {
    return obj.error;
  }
  if (obj.error && typeof obj.error === "object") {
    const nested = obj.error as Record<string, unknown>;
    if (typeof nested.message === "string" && nested.message.trim()) {
      return nested.message;
    }
  }
  if (typeof obj.message === "string" && obj.message.trim()) {
    return obj.message;
  }
  return fallback;
}
