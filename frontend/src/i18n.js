import en from "./locales/en.json";
import dr from "./locales/dr.json";
import ps from "./locales/ps.json";
import reportTranslations from "./locales/reports";
import interfaceMessages from "./locales/interface.json";

const resources = {
  en: { ...en, reports: reportTranslations.en },
  dr: { ...dr, reports: reportTranslations.dr },
  ps: { ...ps, reports: reportTranslations.ps },
};

const LANGUAGE_KEY = "cms.language";
let currentLang = localStorage.getItem(LANGUAGE_KEY) || "en";
if (!resources[currentLang]) currentLang = "en";

const applyDocumentDirection = (lang) => {
  document.documentElement.lang = lang;
  const isRTL = lang === "dr" || lang === "ps";
  document.documentElement.dir = isRTL ? "rtl" : "ltr";
};

export const setLanguage = (lang) => {
  if (!resources[lang]) return;
  currentLang = lang;
  localStorage.setItem(LANGUAGE_KEY, lang);
  applyDocumentDirection(lang);

  window.dispatchEvent(new Event("languageChange"));
};

const interpolate = (message, params) =>
  message.replace(/\{\{([^{}]+)\}\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );

const resolve = (resource, key) =>
  key.split(".").reduce((value, part) => value?.[part], resource);

export const t = (key, params = {}, lang = currentLang) => {
  const value = resolve(resources[lang], key) ?? resolve(resources.en, key);
  return interpolate(typeof value === "string" ? value : key, params);
};

// Reuse the existing keyed catalog for shared labels. The source-message catalog
// covers screens that were introduced without translation keys.
const normalizeMessage = (value) => value.trim().replace(/\s+/g, " ").toLowerCase();
const sourceMessages = { dr: {}, ps: {} };
const collectMessages = (english, key = "") => {
  for (const [name, value] of Object.entries(english)) {
    const path = key ? key + "." + name : name;
    if (typeof value === "string") {
      for (const lang of ["dr", "ps"]) {
        const translated = resolve(resources[lang], path);
        if (typeof translated === "string") sourceMessages[lang][normalizeMessage(value)] = translated;
      }
    } else if (value && typeof value === "object") collectMessages(value, path);
  }
};
collectMessages(resources.en);
for (const [message, translations] of Object.entries(interfaceMessages)) {
  for (const lang of ["dr", "ps"]) sourceMessages[lang][normalizeMessage(message)] = translations[lang];
}

export const translate = (message, params = {}) => {
  if (typeof message !== "string") return message;
  const normalized = normalizeMessage(message);
  const lookup = sourceMessages[currentLang] || {};
  let translated = lookup[normalized];
  if (!translated) {
    // Keep punctuation and required-field markers when reusing a shared label.
    const suffix = message.match(/([.:\u2026*]+)\s*$/)?.[1] || "";
    const base = normalizeMessage(message.replace(/[.:\u2026*]+\s*$/, ""));
    if (lookup[base]) translated = lookup[base].replace(/[.:\u2026*]+\s*$/, "") + suffix;
  }
  return interpolate(translated || message, params);
};

export const getLanguage = () => currentLang;

applyDocumentDirection(currentLang);
