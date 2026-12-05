import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useState } from "react";
import toast from "react-hot-toast";
import instance from "../../api/axiosInstance";
import Modal from "../../components/common/Modal";
import CalendarDatePicker from "../../components/common/CalendarDatePicker";
import Button from "../../components/ui/Button";
import { useCalendar } from "../../hooks/useCalendar";
import { formatDate, parseDate, todayIso } from "../../utils/calendar";
import ExpenseAllocationEditor, { controlClass, Field } from "./ExpenseAllocationEditor";
import { allocationError, allocationPreview, errorMessage, requestKey, toMinor } from "./expenseAllocation";

export default function ServiceExpenseForm({ expense, options, categories, canPay, onClose, onSaved }) {
  useLanguage();
  const { calendar } = useCalendar("services");
  const [draft, setDraft] = useState(() => expense ? {
    ...expense, expense_date: parseDate(expense.expense_date, expense.calendar_type || calendar),
    // Keep expanded targets as saved until the user explicitly changes allocation.
    allocation_scope: ["ALL_PROJECTS", "ALL_APARTMENTS", "PROJECT_APARTMENTS"].includes(expense.allocation_scope) ? "CUSTOM" : expense.allocation_scope,
    project_ids: expense.selected_projects || [],
    allocations: (expense.allocation_breakdown || []).map(({ project, apartment, amount }) => ({ project, apartment, amount })),
  } : { title: "", category: "", description: "", amount: "", currency: "AFN", expense_date: todayIso(),
    reference_number: "", notes: "", allocation_scope: "COMPANY", allocation_method: "EQUAL",
    fully_allocated: false, project_ids: [], allocations: [] });
  const [allocationChanged, setAllocationChanged] = useState(false);
  const [payment, setPayment] = useState({ enabled: false, amount: "", payment_date: todayIso(), payment_method: options.payment_methods?.[0]?.value || "", reference_number: "", idempotency_key: requestKey() });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = (patch) => setDraft((previous) => ({ ...previous, ...patch }));
  const submit = async (event) => {
    event.preventDefault();
    const invalid = allocationError(draft, options);
    if (invalid) return setError(invalid);
    if (payment.enabled && (!Number.isFinite(toMinor(payment.amount)) || toMinor(payment.amount) <= 0 || toMinor(payment.amount) > toMinor(draft.amount))) {
      return setError(translate("The initial payment must be positive and cannot exceed the expense."));
    }
    setBusy(true);
    setError("");
    try {
      const payload = Object.fromEntries(["title", "category", "description", "amount", "currency", "reference_number", "notes"].map((key) => [key, draft[key]]));
      payload.expense_date = formatDate(draft.expense_date, calendar);
      if (!expense || allocationChanged) {
        Object.assign(payload, { allocation_scope: draft.allocation_scope, allocation_method: draft.allocation_method,
          fully_allocated: draft.fully_allocated, project_ids: ["PROJECTS", "PROJECT_APARTMENTS"].includes(draft.allocation_scope) ? draft.project_ids : [],
          allocations: allocationPreview(draft, options).map(({ cents: _cents, ...row }) => row) });
      }
      if (!expense && payment.enabled) {
        const { enabled: _enabled, ...details } = payment;
        payload.initial_payment = { ...details, currency: draft.currency, payment_date: formatDate(payment.payment_date, calendar) };
      }
      const response = expense ? await instance.patch(`services/expenses/${expense.id}/`, payload) : await instance.post("services/expenses/", payload);
      const failures = [];
      for (const file of files) {
        try {
          const data = new FormData();
          data.append("file", file);
          await instance.post(`services/expenses/${response.data.id}/attachments/`, data);
        } catch (failure) { failures.push(`${file.name}: ${errorMessage(failure)}`); }
      }
      toast.success(expense ? translate("Expense updated.") : translate("Expense created."));
      if (failures.length) toast.error(translate("Expense saved. Upload these attachments again from details: {{files}}", { "files": failures.join("; ") }), { duration: 10000 });
      onSaved(response.data);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally { setBusy(false); }
  };
  return <Modal isOpen onClose={() => !busy && onClose()} title={expense ? translate("Edit service expense") : translate("Add service expense")} size="xl">
    <form onSubmit={submit} className="space-y-6">
      {error && <div role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-600">{error}</div>}
      <section className="space-y-3"><h3 className="font-semibold">{translate("1. Basic information")}</h3>
        <div className="grid gap-3 md:grid-cols-2"><Field label={translate("Expense title")}><input className={controlClass} required maxLength={255} value={draft.title} onChange={(e) => change({ title: e.target.value })} /></Field>
          <Field label={translate("Expense category")}><select className={controlClass} required value={draft.category} onChange={(e) => change({ category: e.target.value })}><option value="">{translate("Select category")}</option>{categories.filter((c) => c.is_active || c.id === expense?.category).map((c) => <option key={c.id} value={c.id}>{translate(c.name)}{!c.is_active ? translate(" (inactive)") : ""}</option>)}</select></Field>
          <CalendarDatePicker label={translate("Expense date")} required module="services" value={draft.expense_date} onChange={(expense_date) => change({ expense_date })} />
          <Field label={translate("Reference / receipt number")}><input className={controlClass} maxLength={100} value={draft.reference_number} onChange={(e) => change({ reference_number: e.target.value })} /></Field>
        </div><Field label={translate("Description")}><textarea className={controlClass} rows={2} value={draft.description} onChange={(e) => change({ description: e.target.value })} /></Field>
      </section>
      <section className="space-y-3 border-t border-[var(--border)] pt-4"><h3 className="font-semibold">{translate("2. Expense amount")}</h3><div className="grid gap-3 md:grid-cols-2">
        <Field label={translate("Total amount")}><input className={controlClass} required type="number" min="0.01" step="0.01" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} /></Field>
        <Field label={translate("Currency")}><select className={controlClass} value={draft.currency} disabled={Boolean(expense?.payments?.length)} onChange={(e) => change({ currency: e.target.value })}>{(options.currencies || []).map((c) => <option key={c.value} value={c.value}>{translate(c.label)}</option>)}</select></Field>
      </div></section>
      <section className="space-y-3 border-t border-[var(--border)] pt-4"><h3 className="font-semibold">{translate("3. Allocation configuration")}</h3>
        {expense && !allocationChanged && <p className="text-xs text-[var(--muted)]">{translate("Showing saved allocation targets. Existing targets stay unchanged unless you change allocation controls.")}</p>}
        <ExpenseAllocationEditor value={draft} options={options} onChange={(next) => { setDraft(next); setAllocationChanged(true); }} />
      </section>
      <section className="space-y-3 border-t border-[var(--border)] pt-4"><h3 className="font-semibold">{translate("4. Payment information")}</h3>
        {!expense && canPay ? <><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={payment.enabled} onChange={(e) => setPayment({ ...payment, enabled: e.target.checked })} />{translate("Record an initial payment")}</label>
          {payment.enabled && <div className="grid gap-3 md:grid-cols-2">
            <Field label={translate("Payment amount")}><input className={controlClass} required type="number" min="0.01" max={draft.amount} step="0.01" value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} /></Field>
            <CalendarDatePicker label={translate("Payment date")} required module="services" value={payment.payment_date} onChange={(payment_date) => setPayment({ ...payment, payment_date })} />
            <Field label={translate("Payment method")}><select className={controlClass} value={payment.payment_method} onChange={(e) => setPayment({ ...payment, payment_method: e.target.value })}>{(options.payment_methods || []).map((m) => <option key={m.value} value={m.value}>{translate(m.label)}</option>)}</select></Field>
            <Field label={translate("Payment reference")}><input className={controlClass} maxLength={100} value={payment.reference_number} onChange={(e) => setPayment({ ...payment, reference_number: e.target.value })} /></Field>
          </div>}</> : <p className="text-sm text-[var(--muted)]">{expense ? translate("Record payments and view payment history in expense details.") : translate("This expense will be recorded as unpaid.")}</p>}
      </section>
      <section className="space-y-3 border-t border-[var(--border)] pt-4"><h3 className="font-semibold">{translate("5. Attachments and notes")}</h3>
        <Field label={translate("Receipts and documents")}><input className={controlClass} type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.dwg,.zip" onChange={(e) => setFiles(Array.from(e.target.files || []))} /></Field>
        <p className="text-xs text-[var(--muted)]">{translate("Up to 50 MB per file. Existing receipts remain in the expense history.")}</p>
        <Field label={translate("Notes")}><textarea className={controlClass} rows={3} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} /></Field>
      </section>
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-[var(--border)] bg-[var(--card)] pt-3"><Button variant="secondary" disabled={busy} onClick={onClose}>{translate("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? translate("Saving…") : expense ? translate("Save changes") : translate("Create expense")}</Button></div>
    </form>
  </Modal>;
}
