import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Download, Plus, RefreshCw, Search, Settings2, Receipt } from "lucide-react";
import instance from "../../api/axiosInstance";
import { useAuth } from "../../auth/AuthContext";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import CalendarDatePicker from "../../components/common/CalendarDatePicker";
import { useCalendar } from "../../hooks/useCalendar";
import { formatDate } from "../../utils/calendar";
import ServiceExpenseForm from "./ServiceExpenseForm";
import ServiceExpenseDetail, { ExpenseStatus } from "./ServiceExpenseDetail";
import ServiceExpenseCategories from "./ServiceExpenseCategories";
import ServiceExpenseReports, { ServiceFinancialSummary } from "./ServiceExpenseReports";
import { controlClass, Field } from "./ExpenseAllocationEditor";
import { errorMessage, money } from "./expenseAllocation";
import "../../styles/compact-workspace.css";

const EMPTY_FILTERS = { search: "", project: "", apartment: "", category: "", currency: "", payment_status: "", allocation_scope: "", state: "", period: "", date_from: "", date_to: "" };
const EMPTY_OPTIONS = { projects: [], apartments: [], currencies: [], payment_methods: [], allocation_scopes: [] };

export default function ServiceExpensesPage() {
  useLanguage();
  const { permissions = [] } = useAuth();
  const can = (permission) => permissions.includes("*") || permissions.includes(permission);
  const canView = can("service_expenses.view");
  const canReport = can("service_expense_reports.view");
  const canOptions = canView || canReport || can("service_expenses.create") || can("service_expenses.update");
  const { calendar } = useCalendar("services");
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const base = location.pathname.startsWith("/data-entry") ? "/data-entry/service-expenses" : "/manager/service-expenses";
  const [options, setOptions] = useState(EMPTY_OPTIONS);
  const [categories, setCategories] = useState([]);
  const [optionsReady, setOptionsReady] = useState(false);
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [report, setReport] = useState(null);
  const [expense, setExpense] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reportError, setReportError] = useState("");
  const [optionsError, setOptionsError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState("expenses");
  const [form, setForm] = useState(null);
  const [showCategories, setShowCategories] = useState(false);
  const [exporting, setExporting] = useState(false);
  const reload = useCallback(() => setRefresh((n) => n + 1), []);
  const loadCategories = useCallback(async () => {
    const result = await instance.get("services/expense-categories/");
    setCategories(result.data.results || result.data);
  }, []);
  useEffect(() => {
    let current = true;
    setOptionsReady(false);
    Promise.all([
      canOptions ? instance.get("services/expenses/options/") : Promise.resolve({ data: EMPTY_OPTIONS }),
      instance.get("services/expense-categories/"),
    ]).then(([choices, categoryResponse]) => {
      if (!current) return;
      setOptions(choices.data); setCategories(categoryResponse.data.results || categoryResponse.data); setOptionsError(""); setOptionsReady(true);
    }).catch((e) => { if (current) setOptionsError(errorMessage(e)); });
    return () => { current = false; };
  }, [canOptions, refresh]);
  useEffect(() => {
    let current = true;
    setError(""); setLoading(true);
    const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ""));
    if (id) {
      if (!canView) { setLoading(false); return; }
      instance.get(`services/expenses/${id}/`).then((r) => { if (current) setExpense(r.data); }).catch((e) => { if (current) { setError(errorMessage(e)); setExpense(null); } }).finally(() => { if (current) setLoading(false); });
    } else if (canView) {
      instance.get("services/expenses/", { params: { ...params, page, page_size: 25 } }).then((r) => {
        if (current) { setRows(r.data.results || []); setCount(r.data.count || 0); }
      }).catch((e) => { if (current) { setError(errorMessage(e)); setRows([]); } }).finally(() => { if (current) setLoading(false); });
    } else setLoading(false);
    return () => { current = false; };
  }, [id, filters, page, refresh, canView]);
  useEffect(() => {
    if (!canReport || id) return;
    let current = true;
    const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ""));
    setReport(null); setReportError("");
    instance.get("services/expenses/summary/", { params }).then((r) => { if (current) setReport(r.data); }).catch((e) => { if (current) setReportError(errorMessage(e)); });
    return () => { current = false; };
  }, [filters, refresh, canReport, id]);
  const applyFilters = (event) => {
    event.preventDefault();
    const next = { ...draftFilters };
    if (next.period !== "custom") { next.date_from = ""; next.date_to = ""; }
    else { next.date_from = formatDate(next.date_from, calendar); next.date_to = formatDate(next.date_to, calendar); }
    setFilters(next); setPage(1);
  };
  const exportFile = async (kind) => {
    setExporting(true); setError("");
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ""));
      const response = await instance.get("services/expenses/export/", { params: { ...params, export: kind }, responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const a = document.createElement("a"); a.href = url; a.download = `service-expenses.${kind}`; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setError(errorMessage(e)); } finally { setExporting(false); }
  };
  const filterChange = (patch) => setDraftFilters((previous) => ({ ...previous, ...patch }));
  const notices = <>{optionsError && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-600">{optionsError}</p>}{error && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-600">{error}</p>}</>;
  const overlays = <>{form && <ServiceExpenseForm key={form.expense?.id || "new"} expense={form.expense} options={options} categories={categories} canPay={can("service_expense_payments.record")} onClose={() => setForm(null)} onSaved={(saved) => { setForm(null); reload(); if (canView) navigate(`${base}/${saved.id}`); }} />}{showCategories && <ServiceExpenseCategories categories={categories} onClose={() => setShowCategories(false)} onChanged={loadCategories} />}</>;
  if (id) return <div className="workspace-compact workspace-compact--service-expenses space-y-3 p-2 text-[var(--text)] sm:p-3">{notices}{loading ? <p role="status" className="p-8 text-center text-[var(--muted)]">{translate("Loading expense…")}</p> : expense && canView ? <ServiceExpenseDetail expense={expense} options={options} can={can} onBack={() => navigate(base)} onEdit={() => setForm({ expense })} onChanged={reload} /> : <><p className="p-6 text-sm text-[var(--muted)]">{translate("This expense is unavailable or you do not have access.")}</p><Button onClick={() => navigate(base)}>{translate("Back to expenses")}</Button></>}{overlays}</div>;
  return <div className="workspace-compact workspace-compact--service-expenses space-y-3 p-2 text-[var(--text)] sm:p-3">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--primary)]">{translate("Services / Financial management")}</p><h1 className="mt-1 text-2xl font-bold">{translate("Service Expenses")}</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted)]">{translate("Track operating costs, allocate shares across buildings and apartments, and reconcile service funds.")}</p></div>
      <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={reload} leftIcon={<RefreshCw size={15} />}>{translate("Refresh")}</Button>{can("service_expense_categories.manage") && <Button variant="secondary" onClick={() => setShowCategories(true)} leftIcon={<Settings2 size={15} />}>{translate("Categories")}</Button>}{can("service_expenses.create") && <Button disabled={!optionsReady} onClick={() => setForm({ expense: null })} leftIcon={<Plus size={16} />}>{translate("Add Expense")}</Button>}</div>
    </div>
    {notices}
    <form onSubmit={applyFilters} className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={translate("Search expenses")}><div className="relative"><Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" /><input className={`${controlClass} ps-9`} placeholder={translate("Title, description or reference")} value={draftFilters.search} onChange={(e) => filterChange({ search: e.target.value })} /></div></Field>
        <Field label={translate("Project")}><select className={controlClass} value={draftFilters.project} onChange={(e) => filterChange({ project: e.target.value, apartment: "" })}><option value="">{translate("All projects")}</option>{options.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label={translate("Category")}><select className={controlClass} value={draftFilters.category} onChange={(e) => filterChange({ category: e.target.value })}><option value="">{translate("All categories")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{translate(c.name)}</option>)}</select></Field>
        <Field label={translate("Date range")}><select className={controlClass} value={draftFilters.period} onChange={(e) => filterChange({ period: e.target.value })}>{[["", translate("All time")], ["today", translate("Today")], ["week", translate("This week")], ["month", translate("This month")], ["year", translate("This year")], ["custom", translate("Custom range")]].map(([value, label]) => <option key={value} value={value}>{translate(label)}</option>)}</select></Field>
      </div>
      <details><summary className="cursor-pointer text-xs font-semibold text-[var(--primary)]">{translate("Advanced filters")}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={translate("Apartment")}><select className={controlClass} value={draftFilters.apartment} onChange={(e) => filterChange({ apartment: e.target.value })}><option value="">{translate("All apartments")}</option>{options.apartments.filter((a) => !draftFilters.project || String(a.project) === draftFilters.project).map((a) => <option key={a.id} value={a.id}>{a.project_name} / {a.building_name} / {a.apartment_number}</option>)}</select></Field>
        <Field label={translate("Payment status")}><select className={controlClass} value={draftFilters.payment_status} onChange={(e) => filterChange({ payment_status: e.target.value })}><option value="">{translate("All payment statuses")}</option><option value="UNPAID">{translate("Unpaid")}</option><option value="PARTIAL">{translate("Partially paid")}</option><option value="PAID">{translate("Paid")}</option></select></Field>
        <Field label={translate("Allocation type")}><select className={controlClass} value={draftFilters.allocation_scope} onChange={(e) => filterChange({ allocation_scope: e.target.value })}><option value="">{translate("All allocation types")}</option>{options.allocation_scopes.map((o) => <option key={o.value} value={o.value}>{translate(o.label)}</option>)}</select></Field>
        <Field label={translate("Currency")}><select className={controlClass} value={draftFilters.currency} onChange={(e) => filterChange({ currency: e.target.value })}><option value="">{translate("All currencies")}</option>{options.currencies.map((o) => <option key={o.value} value={o.value}>{translate(o.label)}</option>)}</select></Field>
        <Field label={translate("Record state")}><select className={controlClass} value={draftFilters.state} onChange={(e) => filterChange({ state: e.target.value })}><option value="">{translate("Active expenses")}</option><option value="cancelled">{translate("Cancelled expenses")}</option><option value="all">{translate("All records")}</option></select></Field>
      </div></details>
      {draftFilters.period === "custom" && <div className="grid gap-3 sm:grid-cols-2"><CalendarDatePicker module="services" label={translate("From date")} required value={draftFilters.date_from} onChange={(date_from) => filterChange({ date_from })} /><CalendarDatePicker module="services" label={translate("To date")} required value={draftFilters.date_to} onChange={(date_to) => filterChange({ date_to })} /></div>}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="ghost" onClick={() => { setDraftFilters(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setPage(1); }}>{translate("Clear filters")}</Button><Button type="submit" variant="secondary">{translate("Apply filters")}</Button></div>
    </form>
    {canReport && <>{reportError ? <p role="alert" className="text-sm text-rose-600">{reportError}</p> : report ? <ServiceFinancialSummary report={report} currency={options.currencies[0]?.value || "AFN"} /> : <p role="status" className="text-sm text-[var(--muted)]">{translate("Loading financial overview…")}</p>}</>}
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex gap-1 rounded-lg bg-[var(--hover)] p-1">{canView && <Button size="sm" variant={tab === "expenses" ? "primary" : "ghost"} onClick={() => setTab("expenses")}>{translate("Expenses")}</Button>}{canReport && <Button size="sm" variant={tab === "reports" || !canView ? "primary" : "ghost"} onClick={() => setTab("reports")}>{translate("Reports")}</Button>}</div>{can("service_expense_reports.export") && <div className="flex gap-2"><Button size="sm" variant="secondary" disabled={exporting} onClick={() => exportFile("csv")} leftIcon={<Download size={14} />}>{translate("Export CSV")}</Button><Button size="sm" variant="secondary" disabled={exporting} onClick={() => exportFile("xlsx")}>{translate("Export Excel")}</Button></div>}</div>
    {(tab === "reports" || !canView) && canReport ? <ServiceExpenseReports report={report} /> : canView ? <Card contentClassName="p-0">
      <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-start text-sm"><thead className="bg-[var(--hover)] text-xs uppercase text-[var(--muted)]"><tr>{[translate("Expense"), translate("Category"), translate("Amount"), translate("Paid amount"), translate("Remaining"), translate("Allocation"), translate("Expense date"), translate("Status"), translate("Actions")].map((h) => <th key={h} className="px-3 py-3">{translate(h)}</th>)}</tr></thead><tbody>{!loading && rows.map((row) => <tr key={row.id} className="border-t border-[var(--border)] hover:bg-[var(--hover)]"><td className="max-w-52 px-3 py-3"><Link className="font-semibold text-[var(--primary)] hover:underline" to={`${base}/${row.id}`}>{row.title}</Link>{row.reference_number && <p className="mt-1 text-xs text-[var(--muted)]">{row.reference_number}</p>}</td><td className="px-3 py-3">{translate(row.category_name)}</td><td className="whitespace-nowrap px-3 py-3 font-semibold tabular-nums">{money(row.amount, row.currency)}</td><td className="whitespace-nowrap px-3 py-3 tabular-nums">{money(row.total_paid, row.currency)}</td><td className="whitespace-nowrap px-3 py-3 tabular-nums">{money(row.remaining_amount, row.currency)}</td><td className="px-3 py-3"><span>{row.allocation_breakdown?.length || 0}{" "}{translate("targets")}</span><p className="mt-1 text-xs text-[var(--muted)]">{Number(row.unallocated_amount) ? translate("{{amount}} unallocated", { "amount": money(row.unallocated_amount, row.currency) }) : translate("Fully allocated")}</p></td><td className="whitespace-nowrap px-3 py-3">{row.expense_date}</td><td className="px-3 py-3"><ExpenseStatus expense={row} /></td><td className="px-3 py-3"><Link className="text-xs font-semibold text-[var(--primary)]" to={`${base}/${row.id}`}>{translate("View details")}</Link></td></tr>)}</tbody></table>
        {loading ? <p role="status" className="p-12 text-center text-sm text-[var(--muted)]">{translate("Loading expenses…")}</p> : !rows.length && <div className="flex flex-col items-center gap-2 p-12 text-center"><Receipt className="h-8 w-8 text-[var(--muted)]" /><b>{translate("No service expenses found")}</b><p className="text-sm text-[var(--muted)]">{translate("Add an expense or adjust your filters.")}</p></div>}
      </div><div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted)]"><span>{count}{" "}{translate("expenses · Page")}{" "}{page}{" " + translate("of") + " "}{Math.max(1, Math.ceil(count / 25))}</span><div className="flex gap-2"><Button size="sm" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage((n) => n - 1)}>{translate("Previous")}</Button><Button size="sm" variant="secondary" disabled={page * 25 >= count || loading} onClick={() => setPage((n) => n + 1)}>{translate("Next")}</Button></div></div>
    </Card> : <p className="text-sm text-[var(--muted)]">{translate("Your permissions allow creating expenses or managing categories. Viewing expenses requires Service Expenses view access.")}</p>}
    {overlays}
  </div>;
}
