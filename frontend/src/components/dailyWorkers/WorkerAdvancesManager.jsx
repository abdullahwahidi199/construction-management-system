import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useEffect, useMemo, useState } from "react";
import { Edit2, Plus, Printer, RefreshCw, Trash2 } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { useDailyWorkers } from "../../hooks/useDailyWorkers";
import { hasAnyPermission } from "../../../utils/permissions";
import ConfirmDialog from "../common/ConfirmDialog";
import { getFriendlyErrorMessage } from "../../utils/apiErrors";
import toast from "react-hot-toast";
import CalendarDatePicker from "../common/CalendarDatePicker";
import { useCalendar } from "../../hooks/useCalendar";
import { todayIso } from "../../utils/calendar";
import PrintableReceiptModal from "../common/PrintableReceiptModal";

const blankAdvance = {
  worker: "",
  amount: "",
  currency: "AFN",
  date: todayIso(),
  description: "",
};

function money(value, currency) {
  return `${currency} ${Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function deductedAmount(advance) {
  if (advance?.amount_deducted != null) return Number(advance.amount_deducted || 0);
  return Math.max(
    Number(advance?.amount || 0) - Number(advance?.remaining_balance || 0),
    0,
  );
}

export default function WorkerAdvancesManager() {
  useLanguage();
  const {
    fetchWorkers,
    fetchAdvances,
    createAdvance,
    updateAdvance,
    deleteAdvance,
    loading,
  } = useDailyWorkers();
  const { permissions } = useAuth();

  const canCreate = hasAnyPermission(permissions, ["worker_advances.create"]);
  const canUpdate = hasAnyPermission(permissions, ["worker_advances.update"]);
  const canDelete = hasAnyPermission(permissions, ["worker_advances.delete"]);
  const { formatDate, formatDateTime } = useCalendar("worker_advances");

  const [workers, setWorkers] = useState([]);
  const [advances, setAdvances] = useState([]);
  const [workerFilter, setWorkerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedAdvance, setSelectedAdvance] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [receiptAdvance, setReceiptAdvance] = useState(null);

  const load = async () => {
    const params = {};
    if (workerFilter) params.worker = workerFilter;
    if (statusFilter) params.status = statusFilter;
    const [workerData, advanceData] = await Promise.all([
      fetchWorkers(),
      fetchAdvances(params),
    ]);
    setWorkers(workerData);
    setAdvances(advanceData);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [workerFilter, statusFilter]);

  const summary = useMemo(
    () =>
      advances.reduce(
        (acc, advance) => {
          const currency = advance.currency || "AFN";
          acc[currency].total += Number(advance.amount || 0);
          acc[currency].remaining += Number(advance.remaining_balance || 0);
          acc[currency].deducted += deductedAmount(advance);
          acc[currency].count += 1;
          return acc;
        },
        {
          AFN: { total: 0, deducted: 0, remaining: 0, count: 0 },
          USD: { total: 0, deducted: 0, remaining: 0, count: 0 },
        },
      ),
    [advances],
  );

  const handleSubmit = async (payload) => {
    if (selectedAdvance?.id) {
      await updateAdvance(selectedAdvance.id, payload);
      toast.success(translate("Advance updated."));
    } else {
      await createAdvance(payload);
      toast.success(translate("Advance created."));
    }
    setModalOpen(false);
    setSelectedAdvance(null);
    await load();
  };

  const handleDelete = async (advance) => {
    setDeleteTarget(advance);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAdvance(deleteTarget.id);
      toast.success(translate("Advance deleted."));
      setDeleteTarget(null);
      await load();
    } catch {
      // Central axios handling shows the user-facing error.
    }
  };

  const displayDate = (value) => formatDate(value) || value || "-";

  const buildAdvanceReceipt = (advance) => {
    const currency = advance.currency || "AFN";
    const recoveredAmount = deductedAmount(advance);

    return {
      title: translate("Daily Worker Advance Receipt"),
      subtitle: translate("Advance payment record"),
      receiptNumber: `ADV-${String(advance.id || "").padStart(6, "0")}`,
      receiptDate: displayDate(advance.date),
      status: advance.status || "open",
      amountLabel: "Advance Amount",
      amount: advance.amount,
      currency,
      details: [
        { label: translate("Worker"), value: advance.worker_name },
        { label: translate("Worker ID"), value: advance.worker_code },
        { label: translate("Advance Date"), value: displayDate(advance.date) },
        { label: translate("Status"), value: advance.status || "open" },
        { label: translate("Outstanding Balance"), value: money(advance.remaining_balance, currency) },
        { label: translate("Deducted Through Payroll"), value: money(recoveredAmount, currency) },
        { label: translate("Recorded At"), value: formatDateTime(advance.created_at) || "-" },
        { label: translate("Updated At"), value: formatDateTime(advance.updated_at) || "-" },
        { label: translate("Advance ID"), value: advance.id ? `#${advance.id}` : "-" },
      ],
      sections: [
        {
          title: translate("Advance Details"),
          rows: [
            { label: translate("Original Advance"), value: money(advance.amount, currency) },
            { label: translate("Deducted Through Payroll"), value: money(recoveredAmount, currency) },
            { label: translate("Outstanding Balance"), value: money(advance.remaining_balance, currency) },
            { label: translate("Currency"), value: currency },
            { label: translate("Description"), value: advance.description || "-" },
          ],
        },
      ],
      notes: advance.description,
      signatures: [
        translate("Prepared By"),
        translate("Approved By"),
        "Paid By",
        "Worker Signature",
      ],
    };
  };

  const receipt = receiptAdvance ? buildAdvanceReceipt(receiptAdvance) : null;

  return (
    <div className="space-y-5">
      {receipt && (
        <PrintableReceiptModal
          isOpen={Boolean(receiptAdvance)}
          onClose={() => setReceiptAdvance(null)}
          {...receipt}
        />
      )}
      <AdvanceModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setSelectedAdvance(null);
        }}
        onSubmit={handleSubmit}
        advance={selectedAdvance}
        workers={workers}
        loading={loading}
      />
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={translate("Delete advance")}
        message={translate("Delete advance for {{worker}}? This action cannot be undone.", { "worker": deleteTarget?.worker_name || "this worker" })}
        loading={loading}
        confirmLabel={translate("Delete")}
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{translate("Worker Advances")}</h2>
          <p className="text-sm" style={{ color: "var(--muted)" }}>{translate("Track advance payments and payroll deductions for daily workers.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={workerFilter}
            onChange={(e) => setWorkerFilter(e.target.value)}
            className="rounded border px-3 py-2 text-sm"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg)",
              color: "var(--text)",
            }}
          >
            <option value="">{translate("All workers")}</option>
            {workers.map((worker) => (
              <option key={worker.id} value={worker.id}>
                {worker.full_name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded border px-3 py-2 text-sm"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg)",
              color: "var(--text)",
            }}
          >
            <option value="">{translate("All statuses")}</option>
            <option value="open">{translate("Open")}</option>
            <option value="paid">{translate("Paid")}</option>
          </select>
          <button
            onClick={load}
            className="rounded border p-2"
            style={{ borderColor: "var(--border)" }}
            title={translate("Refresh")}
            aria-label={translate("Refresh advances")}
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          {canCreate && (
            <button
              onClick={() => {
                setSelectedAdvance(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded px-4 py-2 text-sm text-white"
              style={{ backgroundColor: "var(--primary)" }}
            >
              <Plus className="h-4 w-4" />{translate("Add Advance")}</button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {["AFN", "USD"].map((currency) => (
          <div
            key={currency}
            className="rounded-lg border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--card)",
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{currency}</h3>
              <span className="text-xs" style={{ color: "var(--muted)" }}>
                {summary[currency].count}{" "}{translate("records")}</span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
              <div>
                <p style={{ color: "var(--muted)" }}>{translate("Total advanced")}</p>
                <p className="font-semibold">{money(summary[currency].total, currency)}</p>
              </div>
              <div>
                <p style={{ color: "var(--muted)" }}>{translate("Deducted")}</p>
                <p className="font-semibold">{money(summary[currency].deducted, currency)}</p>
              </div>
              <div>
                <p style={{ color: "var(--muted)" }}>{translate("Outstanding")}</p>
                <p className="font-semibold">{money(summary[currency].remaining, currency)}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div
        className="overflow-hidden rounded-lg border"
        style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}
      >
        <div className="hidden overflow-x-auto md:block mobile-scrollbar">
        <table className="w-full min-w-[820px] text-sm">
          <thead
            className="uppercase text-xs"
            style={{ backgroundColor: "var(--hover)", color: "var(--muted)" }}
          >
            <tr>
              <th className="px-4 py-3 text-left font-medium">{translate("Worker")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Date")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Amount")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Deducted")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Outstanding")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Status")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Description")}</th>
              <th className="px-4 py-3 text-left font-medium">{translate("Actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {loading ? (
              <tr>
                <td colSpan={8} className="py-6 text-center">{translate("Loading...")}</td>
              </tr>
            ) : advances.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-6 text-center"
                  style={{ color: "var(--muted)" }}
                >{translate("No advances found.")}</td>
              </tr>
            ) : (
              advances.map((advance) => (
                <tr key={advance.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{advance.worker_name}</div>
                    <div className="text-xs" style={{ color: "var(--muted)" }}>
                      {advance.worker_code}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {displayDate(advance.date)}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {money(advance.amount, advance.currency)}
                  </td>
                  <td className="px-4 py-3">
                    {money(deductedAmount(advance), advance.currency)}
                  </td>
                  <td className="px-4 py-3">
                    {money(advance.remaining_balance, advance.currency)}
                  </td>
                  <td className="px-4 py-3 capitalize">{advance.status}</td>
                  <td className="px-4 py-3">{advance.description || "-"}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setReceiptAdvance(advance)}
                        className="rounded border p-2"
                        style={{ borderColor: "var(--border)" }}
                        title={translate("Print receipt")}
                        aria-label={translate("Print advance receipt")}
                      >
                        <Printer className="h-4 w-4" />
                      </button>
                      {canUpdate && (
                        <button
                          onClick={() => {
                            setSelectedAdvance(advance);
                            setModalOpen(true);
                          }}
                          className="rounded border p-2"
                          style={{ borderColor: "var(--border)" }}
                          title={translate("Edit advance")}
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDelete(advance)}
                          className="rounded border p-2 text-red-600"
                          style={{ borderColor: "var(--border)" }}
                          title={translate("Delete advance")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
        <div className="divide-y divide-[var(--border)] md:hidden">
          {loading ? (
            <div className="px-4 py-6 text-center text-sm">{translate("Loading...")}</div>
          ) : advances.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm" style={{ color: "var(--muted)" }}>{translate("No advances found.")}</div>
          ) : (
            advances.map((advance) => (
              <article key={advance.id} className="grid gap-4 p-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold">
                      {advance.worker_name}
                    </h3>
                    <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
                      {advance.worker_code}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--hover)] px-2.5 py-1 text-xs font-semibold capitalize">
                    {advance.status}
                  </span>
                </div>

                <dl className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Date")}</dt>
                    <dd className="mt-1 text-sm font-medium">
                      {displayDate(advance.date)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Amount")}</dt>
                    <dd className="mt-1 text-sm font-bold">
                      {money(advance.amount, advance.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Deducted")}</dt>
                    <dd className="mt-1 text-sm font-medium">
                      {money(deductedAmount(advance), advance.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Outstanding")}</dt>
                    <dd className="mt-1 text-sm font-medium">
                      {money(advance.remaining_balance, advance.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Description")}</dt>
                    <dd className="mt-1 break-words text-sm font-medium">
                      {advance.description || "-"}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
                  <button
                    onClick={() => setReceiptAdvance(advance)}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium"
                    style={{ borderColor: "var(--border)" }}
                    type="button"
                  >
                    <Printer className="h-4 w-4" />{translate("Print")}</button>
                  {canUpdate && (
                    <button
                      onClick={() => {
                        setSelectedAdvance(advance);
                        setModalOpen(true);
                      }}
                      className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium"
                      style={{ borderColor: "var(--border)" }}
                      type="button"
                    >
                      <Edit2 className="h-4 w-4" />{translate("Edit")}</button>
                  )}
                  {canDelete && (
                    <button
                      onClick={() => handleDelete(advance)}
                      className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium text-red-600"
                      style={{ borderColor: "var(--border)" }}
                      type="button"
                    >
                      <Trash2 className="h-4 w-4" />{translate("Delete")}</button>
                  )}
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function AdvanceModal({ open, onClose, onSubmit, advance, workers, loading }) {
  useLanguage();
  const [formData, setFormData] = useState(blankAdvance);
  const [error, setError] = useState("");

  useEffect(() => {
    if (advance) {
      setFormData({
        ...blankAdvance,
        ...advance,
        worker: advance.worker || "",
      });
    } else {
      setFormData(blankAdvance);
    }
    setError("");
  }, [advance, open]);

  if (!open) return null;

  const inputClass =
    "min-h-12 w-full rounded border px-3 py-3 text-base outline-none sm:text-sm";
  const inputStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--bg)",
    color: "var(--text)",
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleDateChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    const payload = {
      worker: formData.worker,
      date: formData.date,
      amount: formData.amount,
      currency: formData.currency,
      description: formData.description || "",
    };
    try {
      await onSubmit(payload);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "Please check the advance details and try again."));
    }
  };

  return (
    <div className="mobile-modal-surface fixed inset-0 z-50 flex bg-black/50">
      <div
        className="mobile-modal-panel flex w-full max-w-2xl flex-col overflow-hidden rounded-lg border shadow-lg"
        style={{
          backgroundColor: "var(--card)",
          borderColor: "var(--border)",
          color: "var(--text)",
        }}
      >
        <div
          className="mobile-modal-header flex items-center justify-between border-b p-4"
          style={{ borderColor: "var(--border)" }}
        >
          <h2 className="text-lg font-semibold">
            {advance ? translate("Edit Advance") : translate("Add Advance")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center justify-center rounded border px-3 py-1 text-sm"
            style={{ borderColor: "var(--border)" }}
          >{translate("Close")}</button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="mobile-modal-content space-y-4 p-4">
            {error && (
              <p className="rounded bg-red-500/10 px-3 py-2 text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label={translate("Worker *")}>
              <select
                required
                name="worker"
                value={formData.worker}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">{translate("Select worker")}</option>
                {workers.map((worker) => (
                  <option key={worker.id} value={worker.id}>
                    {worker.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={translate("Date *")}>
              <CalendarDatePicker
                required
                name="date"
                value={formData.date}
                onChange={(value) => handleDateChange("date", value)}
                module="worker_advances"
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={translate("Amount *")}>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                name="amount"
                value={formData.amount}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={translate("Currency")}>
              <select
                name="currency"
                value={formData.currency}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              >
                <option value="AFN">{"AFN"}</option>
                <option value="USD">{"USD"}</option>
              </select>
            </Field>
            <div className="md:col-span-2">
              <Field label={translate("Description")}>
                <textarea
                  name="description"
                  value={formData.description || ""}
                  onChange={handleChange}
                  rows={3}
                  className={inputClass}
                  style={inputStyle}
                />
              </Field>
            </div>
            </div>
          </div>

          <div
            className="mobile-modal-footer flex justify-end gap-3 border-t px-4 py-4"
            style={{ borderColor: "var(--border)" }}
          >
            <button
              type="button"
              onClick={onClose}
              className="min-h-12 rounded border px-4 py-2 text-sm"
              style={{ borderColor: "var(--border)" }}
            >{translate("Cancel")}</button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-12 rounded px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              style={{ backgroundColor: "var(--primary)" }}
            >
              {loading ? translate("Saving...") : translate("Save Advance")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  useLanguage();
  return (
    <label className="block">
      <span
        className="mb-1 block text-xs font-medium"
        style={{ color: "var(--muted)" }}
      >
        {translate(label)}
      </span>
      {children}
    </label>
  );
}
