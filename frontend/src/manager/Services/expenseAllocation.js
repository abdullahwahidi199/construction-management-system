import { translate } from "../../i18n";
// Use integer minor units for the allocation preview; the API validates Decimal values.
export function toMinor(value) {
  const text = String(value ?? "");
  if (!/^\d{1,13}(\.\d{0,2})?$/.test(text)) return NaN;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function fromMinor(value) {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

export const targetKey = (row) => row.project ? `p:${row.project}` : `a:${row.apartment}`;
export const money = (value, currency = "AFN") => `${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

export function allocationTargets(draft, options) {
  const projects = options.projects || [];
  const apartments = options.apartments || [];
  const selected = (draft.project_ids || []).map(Number);
  switch (draft.allocation_scope) {
    case "COMPANY": return [];
    case "ALL_PROJECTS": return projects.map((project) => ({ project: project.id }));
    case "PROJECTS": return selected.map((project) => ({ project }));
    case "ALL_APARTMENTS": return apartments.map((a) => ({ apartment: a.id }));
    case "PROJECT_APARTMENTS": return apartments.filter((a) => selected.includes(a.project)).map((a) => ({ apartment: a.id }));
    default: return (draft.allocations || []).map(({ project, apartment }) => project ? { project } : { apartment });
  }
}

export function allocationPreview(draft, options) {
  const targets = allocationTargets(draft, options);
  const total = toMinor(draft.amount);
  return targets.map((row, index) => {
    const existing = (draft.allocations || []).find((item) => targetKey(item) === targetKey(row));
    const cents = draft.allocation_method === "EQUAL" && Number.isFinite(total)
      ? Math.floor(total / targets.length) + (index < total % targets.length ? 1 : 0)
      : toMinor(existing?.amount || "0");
    return { ...row, amount: Number.isFinite(cents) ? fromMinor(cents) : existing?.amount || "", cents };
  });
}

export function allocationError(draft, options) {
  const total = toMinor(draft.amount);
  if (!Number.isFinite(total) || total <= 0) return translate("Enter a positive amount with at most two decimal places.");
  const rows = allocationPreview(draft, options);
  if (draft.allocation_scope !== "COMPANY" && !rows.length) return translate("Select at least one allocation target.");
  if (new Set(rows.map(targetKey)).size !== rows.length) return translate("Duplicate allocation targets are not allowed.");
  if (rows.some((row) => !Number.isFinite(row.cents) || row.cents < 0)) return translate("Enter a valid, non-negative amount for each target.");
  const allocated = rows.reduce((sum, row) => sum + row.cents, 0);
  if (allocated > total) return translate("Allocated amounts exceed the expense total.");
  if (draft.fully_allocated && allocated !== total) return translate("Fully allocated expenses must allocate the entire amount.");
  return "";
}

export function targetLabel(row, options) {
  if (row.project) return translate("Project · {{name}}", { "name": options.projects?.find((p) => p.id === row.project)?.name || row.project });
  const apartment = options.apartments?.find((a) => a.id === row.apartment);
  return translate("Apartment · {{project}} / {{building}} / {{number}}", { "project": apartment?.project_name || "", "building": apartment?.building_name || "", "number": apartment?.apartment_number || row.apartment });
}

export function errorMessage(error) {
  const first = (value) => {
    if (Array.isArray(value)) return first(value[0]);
    if (value && typeof value === "object") return first(Object.values(value)[0]);
    return value ? String(value) : "";
  };
  return translate(first(error?.response?.data?.errors || error?.response?.data) || error?.userMessage || error?.message || "The request could not be completed.");
}

export function requestKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
