import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useEffect, useState } from "react";
import { ArrowLeft, Paperclip, Plus, RotateCcw } from "lucide-react";
import toast from "react-hot-toast";
import instance from "../../api/axiosInstance";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import CalendarDatePicker from "../../components/common/CalendarDatePicker";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import { useCalendar } from "../../hooks/useCalendar";
import { formatDate, todayIso } from "../../utils/calendar";
import { resolveFileUrl } from "../../utils/fileUrls";
import { controlClass, Field } from "./ExpenseAllocationEditor";
import { errorMessage, money, requestKey, toMinor } from "./expenseAllocation";

export function ExpenseStatus({ expense }) {
  useLanguage();
  const status = expense.cancelled_at ? "CANCELLED" : expense.payment_status;
  const colors = { PAID: "bg-emerald-500/10 text-emerald-600", PARTIAL: "bg-amber-500/10 text-amber-600", UNPAID: "bg-rose-500/10 text-rose-600", CANCELLED: "bg-[var(--hover)] text-[var(--muted)]" };
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${colors[status] || colors.UNPAID}`}>{({ PAID: translate("Paid"), PARTIAL: translate("Partially paid"), UNPAID: translate("Unpaid"), CANCELLED: translate("Cancelled") })[status]}</span>;
}

export default function ServiceExpenseDetail({ expense, options, can, onBack, onEdit, onChanged }) {
  useLanguage();
  const { calendar } = useCalendar("services");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [payment, setPayment] = useState({ amount: "", payment_date: todayIso(), payment_method: options.payment_methods?.[0]?.value || "", reference_number: "", notes: "", idempotency_key: requestKey() });
  const [showPayment, setShowPayment] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    instance.get(`services/expenses/${expense.id}/history/`).then((r) => { if (current) { setHistory(r.data); setHistoryError(""); } }).catch((e) => { if (current) setHistoryError(errorMessage(e)); });
    return () => { current = false; };
  }, [expense]);
  const pay = async (event) => {
    event.preventDefault();
    if (!Number.isFinite(toMinor(payment.amount)) || toMinor(payment.amount) <= 0 || toMinor(payment.amount) > toMinor(expense.remaining_amount)) return setError(translate("Enter a positive payment within the remaining balance."));
    setBusy(true); setError("");
    try {
      await instance.post(`services/expenses/${expense.id}/payments/`, { ...payment, currency: expense.currency, payment_date: formatDate(payment.payment_date, calendar) });
      setPayment((previous) => ({ ...previous, amount: "", notes: "", reference_number: "", idempotency_key: requestKey() }));
      setShowPayment(false);
      toast.success(translate("Payment recorded."));
      await onChanged();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!reason.trim()) return setError(translate("A reason is required."));
    setBusy(true); setError("");
    try {
      const suffix = confirmation.type === "cancel" ? "cancel/" : `payments/${confirmation.payment.id}/reverse/`;
      await instance.post(`services/expenses/${expense.id}/${suffix}`, { reason });
      setConfirmation(null); setReason("");
      toast.success(confirmation.type === "cancel" ? translate("Expense cancelled.") : translate("Payment reversed."));
      await onChanged();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const upload = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    setBusy(true); setError("");
    try {
      for (const file of files) {
        const data = new FormData(); data.append("file", file);
        await instance.post(`services/expenses/${expense.id}/attachments/`, data);
      }
      toast.success(translate("Attachments uploaded."));
    } catch (e) { setError(errorMessage(e)); } finally { await onChanged(); setBusy(false); }
  };
  return <div className="space-y-5">
    <Button variant="ghost" onClick={onBack} leftIcon={<ArrowLeft size={16} />}>{translate("Back to service expenses")}</Button>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{translate("Service expense #")}{expense.id}</p><h1 className="mt-1 text-2xl font-bold">{expense.title}</h1><p className="mt-1 text-sm text-[var(--muted)]">{translate(expense.category_name)} · {expense.expense_date}</p></div>
      <div className="flex flex-wrap items-center gap-2"><ExpenseStatus expense={expense} />{!expense.cancelled_at && can("service_expenses.update") && <Button variant="secondary" onClick={onEdit}>{translate("Edit expense")}</Button>}{!expense.cancelled_at && can("service_expenses.cancel") && <Button variant="danger" onClick={() => { setReason(""); setError(""); setConfirmation({ type: "cancel" }); }}>{translate("Cancel expense")}</Button>}</div>
    </div>
    {error && !confirmation && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-600">{error}</p>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[[translate("Total expense"), expense.amount], [translate("Total paid"), expense.total_paid], [translate("Remaining balance"), expense.remaining_amount], [translate("Unallocated"), expense.unallocated_amount]].map(([label, value]) => <Card key={label}><p className="text-xs text-[var(--muted)]">{translate(label)}</p><p className="mt-2 break-words text-lg font-bold tabular-nums">{money(value, expense.currency)}</p></Card>)}</div>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title={translate("Expense information")}><dl className="grid grid-cols-2 gap-4 text-sm">{[[translate("Category"), translate(expense.category_name)], [translate("Reference"), expense.reference_number || "—"], [translate("Created by"), expense.created_by_name || "—"], [translate("Created"), expense.created_at], [translate("Expense date"), expense.expense_date], [translate("Distribution"), expense.allocation_method === "EQUAL" ? translate("Equal") : translate("Manual")]].map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--muted)]">{translate(label)}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}</dl>{expense.description && <p className="mt-4 whitespace-pre-wrap text-sm">{expense.description}</p>}{expense.notes && <div className="mt-4 rounded-lg bg-[var(--hover)] p-3 text-sm"><b>{translate("Notes")}</b><p className="mt-1 whitespace-pre-wrap">{expense.notes}</p></div>}{expense.cancelled_at && <div className="mt-4 rounded-lg bg-rose-500/10 p-3 text-sm"><b>{translate("Cancelled")}{" "}{expense.cancelled_at}</b><p>{expense.cancellation_reason}</p></div>}</Card>
      <Card title={translate("Allocation breakdown")}><p className="mb-3 text-xs text-[var(--muted)]">{options.allocation_scopes?.find((s) => s.value === expense.allocation_scope)?.label || expense.allocation_scope}{translate(". Project and apartment shares are counted once.")}</p>
        <div className="space-y-2">{(expense.allocation_breakdown || []).map((row) => <div key={row.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-2 text-sm"><div><span className="text-xs font-semibold text-[var(--primary)]">{row.scope === "PROJECT" ? translate("Entire project") : translate("Apartment")}</span><p>{row.project_name}{row.apartment ? ` / ${row.apartment_number}` : ""}</p></div><b className="whitespace-nowrap tabular-nums">{money(row.amount, expense.currency)}</b></div>)}</div>{!expense.allocation_breakdown?.length && <p className="text-sm text-[var(--muted)]">{translate("Company-wide expense with no allocation targets.")}</p>}
        <div className="mt-3 flex justify-between text-sm"><span>{translate("Unallocated")}</span><b>{money(expense.unallocated_amount, expense.currency)}</b></div>
      </Card>
    </div>
    <Card title={translate("Payment history")} right={!expense.cancelled_at && can("service_expense_payments.record") && Number(expense.remaining_amount) > 0 && <Button size="sm" onClick={() => setShowPayment(!showPayment)} leftIcon={<Plus size={14} />}>{translate("Record payment")}</Button>}>
      {showPayment && <form onSubmit={pay} className="mb-4 grid gap-3 rounded-lg bg-[var(--hover)] p-3 md:grid-cols-2">
        <Field label={translate("Payment amount")}><input className={controlClass} required type="number" min="0.01" step="0.01" max={expense.remaining_amount} value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} /></Field>
        <CalendarDatePicker label={translate("Payment date")} required module="services" value={payment.payment_date} onChange={(payment_date) => setPayment({ ...payment, payment_date })} />
        <Field label={translate("Payment method")}><select className={controlClass} value={payment.payment_method} onChange={(e) => setPayment({ ...payment, payment_method: e.target.value })}>{(options.payment_methods || []).map((m) => <option key={m.value} value={m.value}>{translate(m.label)}</option>)}</select></Field>
        <Field label={translate("Reference number")}><input className={controlClass} maxLength={100} value={payment.reference_number} onChange={(e) => setPayment({ ...payment, reference_number: e.target.value })} /></Field>
        <Field label={translate("Payment notes")}><textarea className={controlClass} value={payment.notes} onChange={(e) => setPayment({ ...payment, notes: e.target.value })} /></Field>
        <div className="flex items-end justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={() => setShowPayment(false)}>{translate("Close")}</Button><Button type="submit" disabled={busy}>{busy ? "Recording…" : translate("Save payment")}</Button></div>
      </form>}
      <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-start text-sm"><thead className="text-xs text-[var(--muted)]"><tr>{[translate("Receipt / reference"), translate("Payment date"), translate("Method"), translate("Amount"), translate("Recorded by"), ""].map((h, i) => <th key={i} className="p-2">{translate(h)}</th>)}</tr></thead><tbody>{(expense.payments || []).map((p) => <tr key={p.id} className={`border-t border-[var(--border)] ${p.reversed_at ? "text-[var(--muted)]" : ""}`}><td className="max-w-56 break-words p-2"><b>{p.receipt_number}</b><p className="text-xs">{p.reference_number}</p>{p.reversed_at && <p className="mt-1 text-xs text-rose-600">{translate("Reversed")}{" "}{p.reversed_at}: {p.reversal_reason}</p>}{p.notes && <p className="text-xs">{p.notes}</p>}</td><td className="p-2">{p.payment_date}</td><td className="p-2">{translate(options.payment_methods?.find((m) => m.value === p.payment_method)?.label || p.payment_method)}</td><td className={`whitespace-nowrap p-2 font-semibold tabular-nums ${p.reversed_at ? "line-through" : ""}`}>{money(p.amount, p.currency)}</td><td className="p-2">{p.recorded_by_name}</td><td className="p-2">{!p.reversed_at && can("service_expense_payments.reverse") && <button type="button" className="inline-flex items-center gap-1 text-xs text-rose-600" onClick={() => { setReason(""); setError(""); setConfirmation({ type: "reverse", payment: p }); }}><RotateCcw size={13} />{translate("Reverse")}</button>}</td></tr>)}</tbody></table>{!expense.payments?.length && <p className="p-6 text-center text-sm text-[var(--muted)]">{translate("No payments recorded. Allocation does not record a payment.")}</p>}</div>
    </Card>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title={translate("Receipts and attachments")}><div className="space-y-2">{(expense.attachments || []).map((a) => <a key={a.id} href={resolveFileUrl(a.file)} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg bg-[var(--hover)] p-3 text-sm text-[var(--primary)]"><Paperclip size={15} /><span className="break-all">{a.name}</span></a>)}{!expense.attachments?.length && <p className="text-sm text-[var(--muted)]">{translate("No attachments yet.")}</p>}</div>{!expense.cancelled_at && (can("service_expenses.update") || can("service_expenses.create")) && <Field label={translate("Upload receipts")}><input className={`${controlClass} mt-3`} disabled={busy} type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.dwg,.zip" onChange={upload} /></Field>}</Card>
      <Card title={translate("Expense history")}>{historyError && <p role="alert" className="text-sm text-rose-600">{historyError}</p>}<div className="max-h-96 space-y-3 overflow-y-auto">{history.map((entry) => <details key={entry.id} className="rounded-lg border border-[var(--border)] p-3 text-sm"><summary className="cursor-pointer"><b>{translate(entry.action.replace("service_expense.", "").replaceAll("_", " "))}</b><span className="mt-1 block text-xs text-[var(--muted)]">{entry.user || translate("System")} · {entry.timestamp}</span></summary><pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs text-[var(--muted)]">{JSON.stringify({ before: entry.old_data, after: entry.new_data, details: entry.metadata }, null, 2)}</pre></details>)}</div></Card>
    </div>
    <ConfirmDialog isOpen={Boolean(confirmation)} title={confirmation?.type === "cancel" ? translate("Cancel service expense") : translate("Reverse expense payment")} onClose={() => !busy && setConfirmation(null)} onConfirm={confirm} loading={busy} confirmLabel={confirmation?.type === "cancel" ? translate("Cancel expense") : translate("Reverse payment")} message={<span className="block space-y-3"><span className="block">{confirmation?.type === "cancel" ? translate("The expense and its history will remain available. Active payments must be reversed first.") : translate("Record a reversal dated today. The original payment remains in the history.")}</span><Field label={translate("Reason")}><textarea className={controlClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} required /></Field>{error && <span role="alert" className="block text-rose-600">{error}</span>}</span>} />
  </div>;
}
