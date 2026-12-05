import { useCallback, useSyncExternalStore } from "react";
import { t, getLanguage } from "../i18n";

const subscribe = (listener) => {
  window.addEventListener("languageChange", listener);
  return () => window.removeEventListener("languageChange", listener);
};

export const useLanguage = () => {
  const lang = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  const localizedT = useCallback((key, params) => t(key, params, lang), [lang]);
  return { t: localizedT, lang };
};
