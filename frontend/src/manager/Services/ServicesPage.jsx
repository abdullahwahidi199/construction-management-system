import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  FileText,
  Loader2,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  WalletCards,
} from "lucide-react";
import toast from "react-hot-toast";

import instance from "../../api/axiosInstance";
import { useAuth } from "../../auth/AuthContext";
import CalendarDatePicker from "../../components/common/CalendarDatePicker";
import CalendarMonthPicker from "../../components/common/CalendarMonthPicker";
import Modal from "../../components/common/Modal";
import PrintableReceiptModal from "../../components/common/PrintableReceiptModal";
import BaseButton from "../../components/ui/Button";
import { useCalendar } from "../../hooks/useCalendar";
import { currentMonthKey, formatMonthKey } from "../../utils/calendar";
import "./ServicesCompact.css";


const PAYMENT_METHODS = [
  ["CASH", "Cash"],
  ["BANK_TRANSFER", "Bank Transfer"],
  ["CHEQUE", "Cheque"],
  ["OTHER", "Other"],
];
const TABS = [
  ["overview", "Overview", CircleDollarSign],
  ["charges", "Monthly Charges", FileText],
  ["payments", "Payments", CreditCard],
  ["setup", "Service Setup", Settings2],
];
const inputClass =
  "min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/15";
const Button = (props) => <BaseButton size="sm" {...props} />;
const listData = (response) => response?.data?.results || response?.data || [];
const firstError = (value) => {
  if (Array.isArray(value)) return firstError(value[0]);
  if (value && typeof value === "object") return firstError(Object.values(value)[0]);
  return value ? translate(String(value)) : "";
};
const money = (value, currency = "AFN") =>
  `${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const requestKey = () => {
  const crypto = globalThis.crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();

  // randomUUID may be unavailable over HTTP, including local network access.
  const bytes = new Uint8Array(16);
  if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
  else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};


function useDraftState(storageKey, initialFactory, isEmpty, restore = (value) => value) {
  const [draft, setDraft] = useState(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      return saved ? restore(JSON.parse(saved)) : initialFactory();
    } catch {
      return initialFactory();
    }
  });
  useEffect(() => {
    try {
      if (isEmpty(draft)) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Preserve the in-memory draft if browser storage is unavailable.
    }
  }, [draft, isEmpty, storageKey]);
  const clear = useCallback(() => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // Resetting state below is sufficient when storage is unavailable.
    }
    setDraft(initialFactory());
  }, [initialFactory, storageKey]);
  return [draft, setDraft, clear];
}


function StatusBadge({ status }) {
  useLanguage();
  const styles = {
    PAID: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    PARTIAL: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    UNPAID: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  };
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${styles[status] || "bg-[var(--hover)] text-[var(--muted)]"}`}>
      {status === "PARTIAL" ? translate("Partial") : status === "PAID" ? translate("Paid") : translate("Unpaid")}
    </span>
  );
}


function FilterBar({ projects, buildings, value, onChange, showPeriod = false, showStatus = false }) {
  useLanguage();
  return (
    <div className="grid gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 md:grid-cols-2 xl:grid-cols-5">
      <select
        aria-label={translate("Project")}
        className={inputClass}
        value={value.project}
        onChange={(event) => onChange({ ...value, project: event.target.value, building: "" })}
      >
        <option value="">{translate("All projects")}</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
      <select
        aria-label={translate("Building")}
        className={inputClass}
        value={value.building}
        onChange={(event) => onChange({ ...value, building: event.target.value })}
      >
        <option value="">{translate("All buildings")}</option>
        {buildings.filter((item) => !value.project || String(item.project) === String(value.project)).map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
      {showPeriod && (
        <CalendarMonthPicker
          label=""
          module="services"
          value={value.service_period}
          onChange={(service_period) => onChange({ ...value, service_period })}
        />
      )}
      {showStatus && (
        <select
          aria-label={translate("Payment status")}
          className={inputClass}
          value={value.status}
          onChange={(event) => onChange({ ...value, status: event.target.value })}
        >
          <option value="">{translate("All statuses")}</option>
          <option value="PAID">{translate("Paid")}</option>
          <option value="PARTIAL">{translate("Partial")}</option>
          <option value="UNPAID">{translate("Unpaid")}</option>
        </select>
      )}
      <label className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
        <input
          aria-label={translate("Search apartments")}
          className={`${inputClass} ps-9`}
          placeholder={translate("Search apartment")}
          value={value.search || ""}
          onChange={(event) => onChange({ ...value, search: event.target.value })}
        />
      </label>
    </div>
  );
}


function StatCard({ label, value, icon: Icon, tone = "primary", onClick }) {
  useLanguage();
  const tones = {
    primary: "bg-[var(--primary)]/10 text-[var(--primary)]",
    success: "bg-emerald-500/10 text-emerald-600",
    warning: "bg-amber-500/10 text-amber-600",
    danger: "bg-rose-500/10 text-rose-600",
  };
  const Component = onClick ? "button" : "div";
  return (
    <Component type={onClick ? "button" : undefined} onClick={onClick} className={`rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-start ${onClick ? "transition hover:border-[var(--primary)]/40 hover:shadow-sm" : ""}`}>
      <div className={`mb-2 flex h-8 w-8 items-center justify-center rounded-lg ${tones[tone]}`}><Icon className="h-4 w-4" /></div>
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{translate(label)}</p>
      <p className="mt-0.5 text-lg font-extrabold text-[var(--text)]">{value}</p>
    </Component>
  );
}


const emptySetupDraft = () => ({ project: "", building: "", search: "", selectedIds: [], rows: {} });
const setupDraftEmpty = (draft) =>
  !draft.project && !draft.building && !draft.search && !draft.selectedIds.length && !Object.keys(draft.rows).length;
const emptyPaymentDraft = (period) => () => ({
  project: "", building: "", search: "", service_period: period,
  selectedIds: [], common_date: "", common_method: "CASH", rows: {},
});
const paymentDraftEmpty = (draft) =>
  !draft.selectedIds.length && !Object.values(draft.rows).some((row) => row.amount || row.reference_number || row.notes);
const restorePaymentDraft = (draft) => ({
  ...draft,
  rows: Object.fromEntries(Object.entries(draft.rows || {}).map(([id, row]) => [id, {
    ...row,
    // Repair rejected legacy keys while preserving valid keys for safe retries.
    idempotency_key: UUID_PATTERN.test(row.idempotency_key) ? row.idempotency_key : requestKey(),
  }])),
});


export default function ServicesPage() {
  const { lang } = useLanguage();
  const dateLocale = lang === "dr" ? "fa-AF" : lang === "ps" ? "ps-AF" : "en";
  const { permissions = [] } = useAuth();
  const allowed = (permission) => permissions.includes("*") || permissions.includes(permission);
  const { calendar } = useCalendar("services");
  const defaultPeriod = currentMonthKey(calendar);
  const [tab, setTab] = useState("overview");
  const [projects, setProjects] = useState([]);
  const [buildings, setBuildings] = useState([]);
  const [apartments, setApartments] = useState([]);
  const [settings, setSettings] = useState([]);
  const [charges, setCharges] = useState([]);
  const [payments, setPayments] = useState([]);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [chargeFilters, setChargeFilters] = useState({ project: "", building: "", service_period: defaultPeriod, status: "", search: "" });
  const [overviewFilters, setOverviewFilters] = useState({ project: "", building: "", service_period: defaultPeriod, status: "", search: "" });
  const [paymentFilters, setPaymentFilters] = useState({ project: "", building: "", service_period: defaultPeriod, search: "", payment_method: "", date_from: "", date_to: "" });
  const [preview, setPreview] = useState(null);
  const [generateAll, setGenerateAll] = useState(true);
  const [generationApartmentIds, setGenerationApartmentIds] = useState([]);
  const [bulkErrors, setBulkErrors] = useState({});
  const [paymentCharge, setPaymentCharge] = useState(null);
  const [adjustCharge, setAdjustCharge] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ amount: "", payment_date: "", payment_method: "CASH", reference_number: "", notes: "", idempotency_key: requestKey() });
  const [adjustForm, setAdjustForm] = useState({ amount: "", adjustment_note: "" });
  const setupFactory = useCallback(emptySetupDraft, []);
  const bulkPaymentFactory = useCallback(emptyPaymentDraft(defaultPeriod), [defaultPeriod]);
  const [setupDraft, setSetupDraft, clearSetupDraft] = useDraftState("cms.services.setup", setupFactory, setupDraftEmpty);
  const [bulkDraft, setBulkDraft, clearBulkDraft] = useDraftState("cms.services.payments", bulkPaymentFactory, paymentDraftEmpty, restorePaymentDraft);

  const loadReferenceData = useCallback(async () => {
    const [projectResponse, buildingResponse, apartmentResponse, settingResponse] = await Promise.all([
      instance.get("projects/"),
      instance.get("projects/buildings/"),
      instance.get("projects/apartments/"),
      instance.get("services/settings/"),
    ]);
    setProjects(listData(projectResponse));
    setBuildings(listData(buildingResponse));
    setApartments(listData(apartmentResponse));
    setSettings(listData(settingResponse));
  }, []);

  const loadCharges = useCallback(async (filters = chargeFilters) => {
    const safeFilters = Object.fromEntries(
      ["project", "building", "service_period", "status", "search"]
        .map((key) => [key, filters[key]])
        .filter(([, value]) => value),
    );
    const response = await instance.get("services/charges/", { params: safeFilters });
    setCharges(listData(response));
  }, [chargeFilters]);

  const loadOverview = useCallback(async () => {
    const response = await instance.get("services/charges/overview/", { params: Object.fromEntries(Object.entries(overviewFilters).filter(([, value]) => value)) });
    setOverview(response.data);
  }, [overviewFilters]);

  const loadPayments = useCallback(async () => {
    const response = await instance.get("services/payments/", { params: Object.fromEntries(Object.entries(paymentFilters).filter(([, value]) => value)) });
    setPayments(listData(response));
  }, [paymentFilters]);

  useEffect(() => {
    setLoading(true);
    loadReferenceData().catch(() => {}).finally(() => setLoading(false));
  }, [loadReferenceData]);
  useEffect(() => { if (tab === "charges" || tab === "payments") loadCharges(tab === "payments" ? { ...bulkDraft, status: "" } : chargeFilters).catch(() => {}); }, [tab, chargeFilters, bulkDraft.project, bulkDraft.building, bulkDraft.service_period, bulkDraft.search, loadCharges]);
  useEffect(() => { if (tab === "overview") loadOverview().catch(() => {}); }, [tab, loadOverview]);
  useEffect(() => { if (tab === "payments") loadPayments().catch(() => {}); }, [tab, loadPayments]);

  const settingsByApartment = useMemo(() => Object.fromEntries(settings.map((item) => [String(item.apartment), item])), [settings]);
  const setupApartments = useMemo(() => apartments.filter((apartment) => {
    const search = setupDraft.search.toLowerCase();
    return (!setupDraft.project || String(apartment.project) === String(setupDraft.project))
      && (!setupDraft.building || String(apartment.building) === String(setupDraft.building))
      && (!search || `${apartment.apartment_number} ${apartment.building_name}`.toLowerCase().includes(search));
  }), [apartments, setupDraft.project, setupDraft.building, setupDraft.search]);
  const setupRow = (apartment) => setupDraft.rows[String(apartment.id)] || settingsByApartment[String(apartment.id)] || {
    apartment: apartment.id, default_fee: "", currency: "AFN", is_active: true, notes: "",
  };
  const updateSetupRow = (apartment, field, value) => setSetupDraft((current) => ({
    ...current,
    rows: { ...current.rows, [String(apartment.id)]: { ...setupRow(apartment), apartment: apartment.id, [field]: value } },
  }));
  const setupSelected = new Set(setupDraft.selectedIds.map(String));
  const toggleSetup = (id) => setSetupDraft((current) => ({
    ...current,
    selectedIds: current.selectedIds.map(String).includes(String(id))
      ? current.selectedIds.filter((value) => String(value) !== String(id))
      : [...current.selectedIds, id],
  }));

  const saveSetup = async () => {
    const selected = apartments.filter((item) => setupSelected.has(String(item.id)));
    if (!selected.length) return toast.error(translate("Select at least one apartment."));
    const rows = selected.map((apartment) => ({ ...setupRow(apartment), apartment: apartment.id }));
    if (rows.some((row) => row.default_fee === "" || Number(row.default_fee) < 0)) return toast.error(translate("Every selected apartment needs a non-negative service fee."));
    setSaving(true);
    try {
      const response = await instance.post("services/settings/bulk/", { rows });
      toast.success(translate("{{created}} created, {{updated}} updated.", { "created": response.data.created, "updated": response.data.updated }));
      clearSetupDraft();
      await loadReferenceData();
    } finally { setSaving(false); }
  };

  const previewGeneration = async () => {
    setSaving(true);
    try {
      const response = await instance.post("services/charges/generate/", {
        project: chargeFilters.project || undefined,
        building: chargeFilters.building || undefined,
        apartment_ids: generateAll ? undefined : generationApartmentIds,
        service_period: chargeFilters.service_period,
        preview: true,
      });
      setPreview(response.data);
    } finally { setSaving(false); }
  };
  const generateCharges = async () => {
    setSaving(true);
    try {
      const response = await instance.post("services/charges/generate/", {
        project: chargeFilters.project || undefined,
        building: chargeFilters.building || undefined,
        apartment_ids: generateAll ? undefined : generationApartmentIds,
        service_period: chargeFilters.service_period,
      });
      toast.success(translate("{{created}} charges created; {{skipped}} skipped.", { "created": response.data.created, "skipped": response.data.skipped }));
      setPreview(null);
      await loadCharges();
    } finally { setSaving(false); }
  };
  const openPayment = (charge) => {
    setPaymentCharge(charge);
    setPaymentForm({ amount: charge.remaining_amount, payment_date: "", payment_method: "CASH", reference_number: "", notes: "", idempotency_key: requestKey() });
  };
  const recordPayment = async (event) => {
    event.preventDefault(); setSaving(true);
    try {
      await instance.post("services/payments/", { ...paymentForm, charge: paymentCharge.id, currency: paymentCharge.currency });
      toast.success(translate("Service payment recorded.")); setPaymentCharge(null);
      await Promise.all([loadCharges(), loadPayments()]);
    } finally { setSaving(false); }
  };
  const submitAdjustment = async (event) => {
    event.preventDefault(); setSaving(true);
    try {
      await instance.post(`services/charges/${adjustCharge.id}/adjust/`, adjustForm);
      toast.success(translate("Service charge adjusted.")); setAdjustCharge(null); await loadCharges();
    } finally { setSaving(false); }
  };

  const outstandingCharges = charges.filter((charge) => Number(charge.remaining_amount) > 0);
  const bulkSelected = new Set(bulkDraft.selectedIds.map(String));
  const bulkRow = (charge) => bulkDraft.rows[String(charge.id)] || {
    charge: charge.id, amount: "", payment_date: bulkDraft.common_date,
    payment_method: bulkDraft.common_method, reference_number: "", notes: "", idempotency_key: requestKey(),
  };
  const updateBulkRow = (charge, field, value) => setBulkDraft((current) => ({
    ...current,
    rows: { ...current.rows, [String(charge.id)]: { ...bulkRow(charge), charge: charge.id, [field]: value } },
  }));
  const applyBulkCommon = (field, value) => setBulkDraft((current) => ({
    ...current,
    [field === "payment_date" ? "common_date" : "common_method"]: value,
    rows: {
      ...current.rows,
      ...Object.fromEntries(outstandingCharges
        .filter((charge) => current.selectedIds.map(String).includes(String(charge.id)))
        .map((charge) => {
          const row = current.rows[String(charge.id)] || bulkRow(charge);
          return [String(charge.id), { ...row, [field]: value }];
        })),
    },
  }));
  const submitBulkPayments = async () => {
    const rows = outstandingCharges.filter((charge) => bulkSelected.has(String(charge.id))).map((charge) => bulkRow(charge)).filter((row) => Number(row.amount) > 0);
    if (!rows.length) return toast.error(translate("Select rows and enter payment amounts."));
    setSaving(true);
    try {
      const response = await instance.post("services/payments/bulk/", { rows });
      if (response.data.failed) {
        setBulkErrors(Object.fromEntries(
          response.data.results
            .filter((item) => !item.success)
            .map((item) => [String(rows[item.index].charge), item.errors]),
        ));
        const succeeded = new Set(response.data.results.filter((item) => item.success).map((item) => String(rows[item.index].charge)));
        setBulkDraft((current) => ({ ...current, selectedIds: current.selectedIds.filter((id) => !succeeded.has(String(id))), rows: Object.fromEntries(Object.entries(current.rows).filter(([id]) => !succeeded.has(id))) }));
        toast.error(translate("{{created}} saved; {{failed}} rows need correction.", { "created": response.data.created, "failed": response.data.failed }));
      } else {
        toast.success(translate("{{created}} payments recorded.", { "created": response.data.created })); setBulkErrors({}); clearBulkDraft();
      }
      await Promise.all([loadCharges({ ...bulkDraft, status: "" }), loadPayments()]);
    } finally { setSaving(false); }
  };

  if (loading) return <div className="flex min-h-[55vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-[var(--primary)]" /></div>;

  return (
    <div className="services-compact space-y-3">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--primary)]">{translate("Apartment services")}</p><h1 className="mt-0.5 text-xl font-extrabold text-[var(--text)]">{translate("Service Charges")}</h1><p className="mt-0.5 text-sm text-[var(--muted)]">{translate("Configure fees, generate monthly charges, collect payments, and monitor outstanding balances.")}</p></div>
        <p className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs font-semibold text-[var(--muted)]">{translate("Calendar:")}{" "}{calendar === "shamsi" ? translate("Afghan Hijri Shamsi") : translate("Gregorian")}</p>
      </header>

      <div className="flex gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--card)] p-1">
        {TABS.map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-bold ${tab === key ? "bg-[var(--primary)] text-white shadow-sm" : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}><Icon className="h-3.5 w-3.5" />{translate(label)}</button>
        ))}
      </div>

      {tab === "overview" && (
        <section className="space-y-3">
          <FilterBar projects={projects} buildings={buildings} value={overviewFilters} onChange={setOverviewFilters} showPeriod showStatus />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {Object.entries(overview?.currencies || { AFN: { charged: 0, collected: 0, outstanding: 0 } }).flatMap(([currency, totals]) => [
              <StatCard key={`${currency}-charged`} label={translate("Total charged ({{currency}})", { "currency": currency })} value={money(totals.charged, currency)} icon={FileText} />,
              <StatCard key={`${currency}-collected`} label={translate("Collected ({{currency}})", { "currency": currency })} value={money(totals.collected, currency)} icon={WalletCards} tone="success" />,
              <StatCard key={`${currency}-outstanding`} label={translate("Outstanding ({{currency}})", { "currency": currency })} value={money(totals.outstanding, currency)} icon={CreditCard} tone="danger" />,
            ])}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <StatCard label={translate("Paid apartments")} value={overview?.paid_count || 0} icon={CheckCircle2} tone="success" onClick={() => { setChargeFilters({ ...overviewFilters, status: "PAID" }); setTab("charges"); }} />
            <StatCard label={translate("Partial apartments")} value={overview?.partial_count || 0} icon={CircleDollarSign} tone="warning" onClick={() => { setChargeFilters({ ...overviewFilters, status: "PARTIAL" }); setTab("charges"); }} />
            <StatCard label={translate("Unpaid apartments")} value={overview?.unpaid_count || 0} icon={CreditCard} tone="danger" onClick={() => { setChargeFilters({ ...overviewFilters, status: "UNPAID" }); setTab("charges"); }} />
          </div>
        </section>
      )}

      {tab === "setup" && (
        <section className="space-y-3">
          <FilterBar projects={projects} buildings={buildings} value={setupDraft} onChange={setSetupDraft} />
          <div className="flex flex-wrap items-end gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
            <Button variant="secondary" onClick={() => setSetupDraft((current) => ({ ...current, selectedIds: [...new Set([...current.selectedIds, ...setupApartments.map((item) => item.id)])] }))}>{translate("Select all filtered")}</Button>
            <Button variant="ghost" onClick={() => setSetupDraft((current) => ({ ...current, selectedIds: [] }))}>{translate("Clear selection")}</Button>
            <input id="service-bulk-amount" className={`${inputClass} max-w-48`} type="number" min="0" step="0.01" placeholder={translate("Amount for selected")} />
            <select id="service-bulk-currency" className={`${inputClass} max-w-32`} defaultValue="AFN"><option value="AFN">{"AFN"}</option><option value="USD">{"USD"}</option></select>
            <Button variant="secondary" onClick={() => {
              const amount = document.getElementById("service-bulk-amount")?.value;
              const currency = document.getElementById("service-bulk-currency")?.value || "AFN";
              if (amount === "" || Number(amount) < 0) return toast.error(translate("Enter a non-negative amount."));
              setSetupDraft((current) => ({
                ...current,
                rows: Object.fromEntries([
                  ...Object.entries(current.rows),
                  ...setupApartments
                    .filter((item) => setupSelected.has(String(item.id)))
                    .map((item) => {
                      const existing = current.rows[String(item.id)] || settingsByApartment[String(item.id)] || {
                        apartment: item.id, is_active: true, notes: "",
                      };
                      return [String(item.id), { ...existing, apartment: item.id, default_fee: amount, currency }];
                    }),
                ]),
              }));
            }}>{translate("Apply amount")}</Button>
            <Button variant="secondary" onClick={() => setupApartments.filter((item) => setupSelected.has(String(item.id))).forEach((item) => updateSetupRow(item, "is_active", true))}>{translate("Activate")}</Button>
            <Button variant="secondary" onClick={() => setupApartments.filter((item) => setupSelected.has(String(item.id))).forEach((item) => updateSetupRow(item, "is_active", false))}>{translate("Deactivate")}</Button>
            <span className="ms-auto text-xs font-bold text-[var(--text)]">{translate("Selected:")}{" "}{setupDraft.selectedIds.length}</span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full min-w-[900px] text-sm"><thead className="bg-[var(--hover)] text-start text-xs uppercase text-[var(--muted)]"><tr><th className="p-3"><input aria-label={translate("Select all filtered apartments")} type="checkbox" checked={setupApartments.length > 0 && setupApartments.every((item) => setupSelected.has(String(item.id)))} onChange={(event) => setSetupDraft((current) => ({ ...current, selectedIds: event.target.checked ? [...new Set([...current.selectedIds, ...setupApartments.map((item) => item.id)])] : current.selectedIds.filter((id) => !setupApartments.some((item) => String(item.id) === String(id))) }))} /></th><th className="p-3">{translate("Apartment")}</th><th className="p-3">{translate("Service fee")}</th><th className="p-3">{translate("Currency")}</th><th className="p-3">{translate("Active")}</th><th className="p-3">{translate("Notes")}</th></tr></thead>
              <tbody>{setupApartments.map((apartment) => { const row = setupRow(apartment); return <tr key={apartment.id} className="border-t border-[var(--border)]"><td className="p-3"><input type="checkbox" checked={setupSelected.has(String(apartment.id))} onChange={() => toggleSetup(apartment.id)} /></td><td className="p-3 font-bold text-[var(--text)]">{apartment.apartment_number}<span className="block text-xs font-normal text-[var(--muted)]">{apartment.project_name} · {apartment.building_name}{" "}{translate("· Floor")}{" "}{apartment.floor_number}</span></td><td className="p-2"><input aria-label={translate("Fee for {{apartment}}", { "apartment": apartment.apartment_number })} className={inputClass} type="number" min="0" step="0.01" value={row.default_fee} onChange={(event) => { updateSetupRow(apartment, "default_fee", event.target.value); if (!setupSelected.has(String(apartment.id))) toggleSetup(apartment.id); }} /></td><td className="p-2"><select className={inputClass} value={row.currency} onChange={(event) => updateSetupRow(apartment, "currency", event.target.value)}><option value="AFN">{"AFN"}</option><option value="USD">{"USD"}</option></select></td><td className="p-3"><input type="checkbox" checked={Boolean(row.is_active)} onChange={(event) => updateSetupRow(apartment, "is_active", event.target.checked)} /></td><td className="p-2"><input className={inputClass} value={row.notes || ""} onChange={(event) => updateSetupRow(apartment, "notes", event.target.value)} /></td></tr>; })}</tbody></table>
          </div>
          <div className="sticky bottom-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/95 p-2 shadow-lg backdrop-blur"><span className="text-xs font-semibold text-[var(--muted)]">{translate("Draft auto-saves and resumes after navigation.")}</span><div className="flex gap-1.5"><Button variant="ghost" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={clearSetupDraft}>{translate("Discard draft")}</Button><Button disabled={saving || !allowed("service_settings.manage")} leftIcon={saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} onClick={saveSetup}>{translate("Save selected")}</Button></div></div>
        </section>
      )}

      {tab === "charges" && (
        <section className="space-y-3">
          <FilterBar projects={projects} buildings={buildings} value={chargeFilters} onChange={(value) => { setChargeFilters(value); setPreview(null); }} showPeriod showStatus />
          {allowed("service_charges.generate") && <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold text-[var(--text)]">{translate("Generate")}{" "}{formatMonthKey(chargeFilters.service_period, calendar, dateLocale)}{" "}{translate("charges")}</h2><p className="text-sm text-[var(--muted)]">{translate("Uses active apartment settings and safely skips existing charges.")}</p></div><Button variant="secondary" disabled={saving || (!generateAll && !generationApartmentIds.length)} onClick={previewGeneration}>{translate("Preview generation")}</Button></div><label className="mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={generateAll} onChange={(event) => { setGenerateAll(event.target.checked); setPreview(null); }} />{translate("Generate for all eligible apartments in these filters")}</label>{!generateAll && <label className="mt-2 block text-sm font-semibold">{translate("Choose apartments")}<select multiple className={`${inputClass} mt-1 min-h-28`} value={generationApartmentIds.map(String)} onChange={(event) => { setGenerationApartmentIds([...event.target.selectedOptions].map((option) => Number(option.value))); setPreview(null); }}>{settings.filter((setting) => setting.is_active && (!chargeFilters.project || String(setting.project) === String(chargeFilters.project)) && (!chargeFilters.building || String(setting.building) === String(chargeFilters.building))).map((setting) => <option key={setting.apartment} value={setting.apartment}>{setting.apartment_number} · {setting.building_name} · {money(setting.default_fee, setting.currency)}</option>)}</select><span className="mt-1 block text-xs font-normal text-[var(--muted)]">{translate("Use Ctrl/Cmd to select more than one apartment.")}</span></label>}{preview && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-[var(--hover)] p-2 text-sm"><b>{preview.eligible}{" "}{translate("eligible")}</b><span>{preview.to_create}{" "}{translate("to create")}</span><span>{preview.already_existed}{" "}{translate("existing")}</span><span>{Object.entries(preview.expected_totals || {}).map(([currency, value]) => money(value, currency)).join(" · ") || money(0)}</span><Button className="ms-auto" disabled={saving || !preview.to_create} onClick={generateCharges}>{translate("Generate charges")}</Button></div>}</div>}
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]"><table className="w-full min-w-[920px] text-sm"><thead className="bg-[var(--hover)] text-start text-xs uppercase text-[var(--muted)]"><tr><th className="p-3">{translate("Apartment")}</th><th className="p-3">{translate("Period")}</th><th className="p-3 text-end">{translate("Charge")}</th><th className="p-3 text-end">{translate("Paid")}</th><th className="p-3 text-end">{translate("Remaining")}</th><th className="p-3">{translate("Status")}</th><th className="p-3 text-end">{translate("Actions")}</th></tr></thead><tbody>{charges.map((charge) => <tr key={charge.id} className="border-t border-[var(--border)]"><td className="p-3 font-bold text-[var(--text)]">{charge.apartment_number}<span className="block text-xs font-normal text-[var(--muted)]">{charge.project_name} · {charge.building_name}</span></td><td className="p-3 text-[var(--muted)]">{charge.period_start} – {charge.period_end}</td><td className="p-3 text-end font-semibold">{money(charge.amount, charge.currency)}</td><td className="p-3 text-end">{money(charge.total_paid, charge.currency)}</td><td className="p-3 text-end font-bold">{money(charge.remaining_amount, charge.currency)}</td><td className="p-3"><StatusBadge status={charge.payment_status} /></td><td className="p-3"><div className="flex justify-end gap-1">{allowed("service_payments.record") && Number(charge.remaining_amount) > 0 && <Button size="sm" onClick={() => openPayment(charge)}>{translate("Record payment")}</Button>}{allowed("service_charges.adjust") && <Button size="sm" variant="ghost" onClick={() => { setAdjustCharge(charge); setAdjustForm({ amount: charge.amount, adjustment_note: "" }); }}><Pencil className="h-4 w-4" /></Button>}</div></td></tr>)}</tbody></table>{!charges.length && <p className="p-8 text-center text-sm text-[var(--muted)]">{translate("No service charges match these filters.")}</p>}</div>
        </section>
      )}

      {tab === "payments" && (
        <section className="space-y-3">
          {allowed("service_payments.record") && <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold text-[var(--text)]">{translate("Bulk payment entry")}</h2><p className="text-sm text-[var(--muted)]">{translate("Unfinished rows auto-save until submitted or discarded.")}</p></div><span className="text-xs font-bold">{translate("Selected:")}{" "}{bulkDraft.selectedIds.length}{" "}{translate("· Entered:")}{" "}{money(outstandingCharges.filter((charge) => bulkSelected.has(String(charge.id))).reduce((sum, charge) => sum + Number(bulkRow(charge).amount || 0), 0))}</span></div><FilterBar projects={projects} buildings={buildings} value={bulkDraft} onChange={setBulkDraft} showPeriod /><div className="grid gap-2 md:grid-cols-2"><CalendarDatePicker label={translate("Common payment date")} module="services" value={bulkDraft.common_date} onChange={(value) => applyBulkCommon("payment_date", value)} /><label className="text-sm font-semibold text-[var(--text)]">{translate("Common payment method")}<select className={`${inputClass} mt-1`} value={bulkDraft.common_method} onChange={(event) => applyBulkCommon("payment_method", event.target.value)}>{PAYMENT_METHODS.map(([value, label]) => <option key={value} value={value}>{translate(label)}</option>)}</select></label></div><div className="max-h-[520px] overflow-auto rounded-lg border border-[var(--border)]"><table className="w-full min-w-[1080px] text-sm"><thead className="sticky top-0 bg-[var(--hover)] text-start text-xs uppercase text-[var(--muted)]"><tr><th className="p-3"><input aria-label={translate("Select all outstanding charges")} type="checkbox" checked={outstandingCharges.length > 0 && outstandingCharges.every((charge) => bulkSelected.has(String(charge.id)))} onChange={(event) => setBulkDraft((current) => ({ ...current, selectedIds: event.target.checked ? [...new Set([...current.selectedIds, ...outstandingCharges.map((charge) => charge.id)])] : current.selectedIds.filter((id) => !outstandingCharges.some((charge) => String(charge.id) === String(id))) }))} /></th><th className="p-3">{translate("Apartment")}</th><th className="p-3 text-end">{translate("Charge")}</th><th className="p-3 text-end">{translate("Paid")}</th><th className="p-3 text-end">{translate("Remaining")}</th><th className="p-3">{translate("Payment now")}</th><th className="p-3">{translate("Date")}</th><th className="p-3">{translate("Method")}</th><th className="p-3">{translate("Reference")}</th><th className="p-3">{translate("Notes")}</th></tr></thead><tbody>{outstandingCharges.map((charge) => { const row = bulkRow(charge); const error = firstError(bulkErrors[String(charge.id)]); return <tr key={charge.id} className={`border-t border-[var(--border)] ${error ? "bg-rose-500/5" : ""}`}><td className="p-3"><input type="checkbox" checked={bulkSelected.has(String(charge.id))} onChange={() => setBulkDraft((current) => ({ ...current, selectedIds: bulkSelected.has(String(charge.id)) ? current.selectedIds.filter((id) => String(id) !== String(charge.id)) : [...current.selectedIds, charge.id] }))} /></td><td className="p-3 font-bold">{charge.apartment_number}<span className="block text-xs font-normal text-[var(--muted)]">{charge.period_start} – {charge.period_end}</span></td><td className="p-3 text-end">{money(charge.amount, charge.currency)}</td><td className="p-3 text-end">{money(charge.total_paid, charge.currency)}</td><td className="p-3 text-end font-bold">{money(charge.remaining_amount, charge.currency)}</td><td className="p-2"><input aria-label={translate("Payment for {{apartment}}", { "apartment": charge.apartment_number })} className={inputClass} type="number" min="0.01" max={charge.remaining_amount} step="0.01" value={row.amount} onChange={(event) => { setBulkErrors((current) => ({ ...current, [String(charge.id)]: undefined })); updateBulkRow(charge, "amount", event.target.value); if (!bulkSelected.has(String(charge.id))) setBulkDraft((current) => ({ ...current, selectedIds: [...current.selectedIds, charge.id] })); }} />{error && <span className="mt-1 block text-xs font-semibold text-[var(--danger)]">{error}</span>}</td><td className="p-2"><CalendarDatePicker module="services" value={row.payment_date} onChange={(value) => updateBulkRow(charge, "payment_date", value)} /></td><td className="p-2"><select className={inputClass} value={row.payment_method} onChange={(event) => updateBulkRow(charge, "payment_method", event.target.value)}>{PAYMENT_METHODS.map(([value, label]) => <option key={value} value={value}>{translate(label)}</option>)}</select></td><td className="p-2"><input className={inputClass} value={row.reference_number} onChange={(event) => updateBulkRow(charge, "reference_number", event.target.value)} /></td><td className="p-2"><input className={inputClass} value={row.notes} onChange={(event) => updateBulkRow(charge, "notes", event.target.value)} /></td></tr>; })}</tbody></table></div><div className="flex flex-wrap justify-end gap-1.5"><Button variant="ghost" onClick={() => { clearBulkDraft(); setBulkErrors({}); }} leftIcon={<Trash2 className="h-3.5 w-3.5" />}>{translate("Discard draft")}</Button><Button disabled={saving} onClick={submitBulkPayments}>{translate("Save payments")}</Button></div></div>}
          <div className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[var(--text)]">{translate("Payment history")}</h2><Button size="sm" variant="ghost" onClick={loadPayments} leftIcon={<RefreshCw className="h-4 w-4" />}>{translate("Refresh")}</Button></div><FilterBar projects={projects} buildings={buildings} value={paymentFilters} onChange={setPaymentFilters} showPeriod /><div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 md:grid-cols-3"><label className="text-sm font-semibold">{translate("Payment method")}<select className={`${inputClass} mt-1.5`} value={paymentFilters.payment_method} onChange={(event) => setPaymentFilters((current) => ({ ...current, payment_method: event.target.value }))}><option value="">{translate("All methods")}</option>{PAYMENT_METHODS.map(([value, label]) => <option key={value} value={value}>{translate(label)}</option>)}</select></label><CalendarDatePicker label={translate("Paid from")} module="services" value={paymentFilters.date_from} onChange={(date_from) => setPaymentFilters((current) => ({ ...current, date_from }))} /><CalendarDatePicker label={translate("Paid to")} module="services" value={paymentFilters.date_to} onChange={(date_to) => setPaymentFilters((current) => ({ ...current, date_to }))} /></div><div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]"><table className="w-full min-w-[900px] text-sm"><thead className="bg-[var(--hover)] text-start text-xs uppercase text-[var(--muted)]"><tr><th className="p-3">{translate("Receipt")}</th><th className="p-3">{translate("Apartment")}</th><th className="p-3">{translate("Period")}</th><th className="p-3">{translate("Payment date")}</th><th className="p-3 text-end">{translate("Amount")}</th><th className="p-3">{translate("Method")}</th><th className="p-3">{translate("Recorded by")}</th><th className="p-3"></th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id} className="border-t border-[var(--border)]"><td className="p-3 font-bold">{payment.receipt_number}</td><td className="p-3">{payment.apartment_number}<span className="block text-xs text-[var(--muted)]">{payment.project_name} · {payment.building_name}</span></td><td className="p-3 text-[var(--muted)]">{payment.period_start} – {payment.period_end}</td><td className="p-3">{payment.payment_date}</td><td className="p-3 text-end font-bold">{money(payment.amount, payment.currency)}</td><td className="p-3">{translate(payment.payment_method_display)}</td><td className="p-3">{payment.recorded_by_name || "—"}</td><td className="p-3 text-end"><Button size="sm" variant="ghost" onClick={() => setReceipt(payment)}><Printer className="h-4 w-4" /></Button></td></tr>)}</tbody></table>{!payments.length && <p className="p-8 text-center text-sm text-[var(--muted)]">{translate("No service payments match these filters.")}</p>}</div></div>
        </section>
      )}

      <Modal isOpen={Boolean(paymentCharge)} onClose={() => setPaymentCharge(null)} title={translate("Record service payment")} size="lg"><form className="space-y-4" onSubmit={recordPayment}>{paymentCharge && <div className="grid gap-3 rounded-xl bg-[var(--hover)] p-4 sm:grid-cols-4"><div><span className="text-xs text-[var(--muted)]">{translate("Apartment")}</span><b className="block">{paymentCharge.apartment_number}</b></div><div><span className="text-xs text-[var(--muted)]">{translate("Charge")}</span><b className="block">{money(paymentCharge.amount, paymentCharge.currency)}</b></div><div><span className="text-xs text-[var(--muted)]">{translate("Paid")}</span><b className="block">{money(paymentCharge.total_paid, paymentCharge.currency)}</b></div><div><span className="text-xs text-[var(--muted)]">{translate("Remaining")}</span><b className="block">{money(paymentCharge.remaining_amount, paymentCharge.currency)}</b></div></div>}<div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">{translate("Payment amount")}<input required className={`${inputClass} mt-1.5`} type="number" min="0.01" max={paymentCharge?.remaining_amount} step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} /></label><CalendarDatePicker required label={translate("Payment date")} module="services" value={paymentForm.payment_date} onChange={(payment_date) => setPaymentForm((current) => ({ ...current, payment_date }))} /><label className="text-sm font-semibold">{translate("Payment method")}<select className={`${inputClass} mt-1.5`} value={paymentForm.payment_method} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))}>{PAYMENT_METHODS.map(([value, label]) => <option key={value} value={value}>{translate(label)}</option>)}</select></label><label className="text-sm font-semibold">{translate("Reference")}<input className={`${inputClass} mt-1.5`} value={paymentForm.reference_number} onChange={(event) => setPaymentForm((current) => ({ ...current, reference_number: event.target.value }))} /></label></div><label className="text-sm font-semibold">{translate("Notes")}<textarea className={`${inputClass} mt-1.5`} rows="3" value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} /></label><div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setPaymentCharge(null)}>{translate("Cancel")}</Button><Button type="submit" disabled={saving}>{translate("Record payment")}</Button></div></form></Modal>
      <Modal isOpen={Boolean(adjustCharge)} onClose={() => setAdjustCharge(null)} title={translate("Adjust monthly charge")}><form className="space-y-4" onSubmit={submitAdjustment}><p className="text-sm text-[var(--muted)]">{translate("This changes only this generated period. The apartment default fee remains unchanged.")}</p><label className="text-sm font-semibold">{translate("Adjusted amount")}<input required className={`${inputClass} mt-1.5`} type="number" min={adjustCharge?.total_paid || 0} step="0.01" value={adjustForm.amount} onChange={(event) => setAdjustForm((current) => ({ ...current, amount: event.target.value }))} /></label><label className="text-sm font-semibold">{translate("Reason")}<input required className={`${inputClass} mt-1.5`} value={adjustForm.adjustment_note} onChange={(event) => setAdjustForm((current) => ({ ...current, adjustment_note: event.target.value }))} /></label><div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setAdjustCharge(null)}>{translate("Cancel")}</Button><Button type="submit" disabled={saving}>{translate("Save adjustment")}</Button></div></form></Modal>
      {receipt && <PrintableReceiptModal isOpen onClose={() => setReceipt(null)} title={translate("Service Payment Receipt")} subtitle={translate("Apartment service charge collection")} receiptNumber={receipt.receipt_number} receiptDate={receipt.payment_date} amount={receipt.amount} currency={receipt.currency} details={[{ label: translate("Apartment"), value: receipt.apartment_number }, { label: translate("Project"), value: receipt.project_name }, { label: translate("Building"), value: receipt.building_name }, { label: translate("Service period"), value: `${receipt.period_start} – ${receipt.period_end}` }, { label: translate("Monthly charge"), value: money(receipt.charge_amount, receipt.currency) }, { label: translate("Previously paid"), value: money(receipt.previous_paid, receipt.currency) }, { label: translate("Remaining after payment"), value: money(receipt.charge_remaining, receipt.currency) }, { label: translate("Payment method"), value: translate(receipt.payment_method_display) }, { label: translate("Reference"), value: receipt.reference_number || "—" }, { label: translate("Recorded by"), value: receipt.recorded_by_name || "—" }]} notes={receipt.notes} signatures={[translate("Received by"), translate("Payer")]} />}
    </div>
  );
}

