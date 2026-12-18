// Price and attribute formatting (Architecture.md 5.4, 6.14, AD-31..33).
// Prices are major-unit numbers, compared and formatted only — never rounded
// or converted. Invalid prices are ineligible upstream (6.8) and format to "".

import { isValidPrice } from "./guards.js";

const formatterCache = new Map();

function formatterFor(locale, currency, whole) {
  const key = `${String(locale)}${String(currency)}${whole ? "0" : "2"}`;
  let formatter = formatterCache.get(key);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    });
    formatterCache.set(key, formatter);
  }
  return formatter;
}

// Plain fallback of 6.14: currency code, a space, then the number with two
// decimals (none for whole numbers). Valid prices need no rounding here.
function plainPrice(price, currency) {
  const plain = Number.isInteger(price) ? price.toFixed(0) : price.toFixed(2);
  const code = typeof currency === "string" && currency.length > 0 ? currency : "";
  return code === "" ? plain : `${code} ${plain}`;
}

// String tables reach format functions either as the t(key, params) function
// from core/i18n.js or as a plain key/value table. Accept both.
function lookupString(strings, key, params) {
  try {
    if (typeof strings === "function") {
      const value = strings(key, params);
      return typeof value === "string" ? value : undefined;
    }
    if (typeof strings === "object" && strings !== null && typeof strings[key] === "string") {
      return strings[key];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function fillTemplate(template, priceText, unitText) {
  return template.split("{price}").join(priceText).split("{unit}").join(unitText);
}

export function formatPrice(price, unitText, options) {
  try {
    if (!isValidPrice(price)) return "";
    const opts = typeof options === "object" && options !== null ? options : {};
    const whole = Number.isInteger(price);
    let text;
    try {
      text = formatterFor(opts.locale, opts.currency, whole).format(price);
    } catch {
      text = plainPrice(price, opts.currency);
    }
    if (typeof unitText === "string" && unitText.length > 0) {
      const template =
        lookupString(opts.strings, "pricePerUnit", { price: text, unit: unitText }) ??
        "{price} / {unit}";
      return fillTemplate(template, text, unitText);
    }
    return text;
  } catch {
    return "";
  }
}

export function formatAttributeValue(def, raw, strings) {
  try {
    if (raw === null || raw === undefined) return "";
    if (typeof raw === "boolean") {
      const key = raw ? "boolTrue" : "boolFalse";
      const looked = lookupString(strings, key, {});
      if (looked !== undefined && looked !== key) return looked;
      return raw ? "Yes" : "No";
    }
    if (typeof raw === "number") {
      if (!Number.isFinite(raw)) return "";
      const text = String(raw);
      const unit =
        typeof def === "object" && def !== null && typeof def.unit === "string" && def.unit.length > 0
          ? def.unit
          : "";
      return unit === "" ? text : `${text} ${unit}`;
    }
    if (typeof raw === "string") {
      const type = typeof def === "object" && def !== null ? def.type : undefined;
      if (type === "number" || type === "bool") return "";
      return raw;
    }
    return "";
  } catch {
    return "";
  }
}
