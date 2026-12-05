import { translate } from "../../i18n";
import { useState, useEffect } from "react";
import { AlertTriangle, CalendarCheck, Edit2, Plus, Printer, Trash2 } from "lucide-react";
import { useDailyWorkers } from "../../hooks/useDailyWorkers";
import { useLanguage } from "../../hooks/useLanguage";
import { useAuth } from "../../auth/AuthContext";
import { hasAnyPermission } from "../../../utils/permissions";
import ConfirmDialog from "../common/ConfirmDialog";
import { getFriendlyErrorMessage } from "../../utils/apiErrors";
import toast from "react-hot-toast";
import CalendarDatePicker from "../common/CalendarDatePicker";
import { useCalendar } from "../../hooks/useCalendar";
import { todayIso } from "../../utils/calendar";
import PrintableReceiptModal from "../common/PrintableReceiptModal";
import Modal from "../common/Modal";

function money(value, currency) {
  return `${currency ? `${currency} ` : ""}${Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function labelize(value) {
  return String(value || "-").replace(/_/g, " ");
}

function parseIsoDate(value) {
  const [year, month, day] = String(value || "").split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

function getDatesInRange(start, end) {
  const startDate = parseIsoDate(start);
  const endDate = parseIsoDate(end);
  if (!startDate || !endDate || startDate > endDate) return [];

  const dates = [];
  const cursor = new Date(startDate);
  while (cursor <= endDate) {
    dates.push(toIsoDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function getMarkedAttendanceCount(dayStatus) {
  if (Array.isArray(dayStatus?.marked_records)) return dayStatus.marked_records.length;
  if (dayStatus?.total_marked != null) return Number(dayStatus.total_marked);
  return Number(dayStatus?.marked_count || 0);
}

function isWorkingAttendanceDay(dayStatus) {
  if (typeof dayStatus?.work_calendar?.is_working_day === "boolean") {
    return dayStatus.work_calendar.is_working_day;
  }
  if (typeof dayStatus?.is_working_day === "boolean") {
    return dayStatus.is_working_day;
  }
  return true;
}

function WorkerPayrollManager({ onOpenAttendance }) {
  const {
    fetchPayrolls,
    fetchWorkers,
    fetchProjects,
    fetchDailyStatus,
    createPayroll,
    updatePayroll,
    deletePayroll,
    generatePayrolls,
    approvePayroll,
    markPayrollPaid,
    loading,
    error,
  } = useDailyWorkers();
  const { t, language } = useLanguage();
  const { permissions } = useAuth();
  const canCreate = hasAnyPermission(permissions, ["daily_worker_payroll.create"]);
  const canUpdate = hasAnyPermission(permissions, ["daily_worker_payroll.update"]);
  const canDelete = hasAnyPermission(permissions, ["daily_worker_payroll.delete"]);
  const isRTL = ["fa", "ps", "dari", "pashto"].includes(language);
  const textAlignment = isRTL ? "text-right" : "text-left";
  const { formatDate, formatDateTime } = useCalendar("daily_worker_payroll");

  const [payrolls, setPayrolls] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedPayroll, setSelectedPayroll] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [generationProject, setGenerationProject] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [markPaidTarget, setMarkPaidTarget] = useState(null);
  const [receiptPayroll, setReceiptPayroll] = useState(null);
  const [validatingAttendance, setValidatingAttendance] = useState(false);
  const [missingAttendanceDates, setMissingAttendanceDates] = useState([]);

  useEffect(() => {
    loadPayrolls();
    loadFormData();
  }, []);

  const loadPayrolls = async () => {
    try {
      const data = await fetchPayrolls();
      setPayrolls(data);
    } catch (err) {
      // Central axios handling shows the user-facing error.
    }
  };

  const loadFormData = async () => {
    try {
      const [workerData, projectData] = await Promise.all([
        fetchWorkers({ status: "active" }),
        fetchProjects(),
      ]);
      setWorkers(workerData);
      setProjects(projectData);
    } catch (err) {
      // Central axios handling shows the user-facing error.
    }
  };

  const handleFormSubmit = async (payload) => {
    if (selectedPayroll?.id) {
      await updatePayroll(selectedPayroll.id, payload);
      toast.success(translate("Payroll updated."));
    } else {
      await createPayroll(payload);
      toast.success(translate("Payroll created."));
    }
    setIsFormOpen(false);
    setSelectedPayroll(null);
    await loadPayrolls();
  };

  const handleEdit = (payroll) => {
    setSelectedPayroll(payroll);
    setIsFormOpen(true);
  };

  const handleDelete = async (payroll) => {
    setDeleteTarget(payroll);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deletePayroll(deleteTarget.id);
      toast.success(translate("Payroll deleted."));
      setDeleteTarget(null);
      await loadPayrolls();
    } catch (err) {
      toast.error(t("WorkerPayrollManager.couldNotDeletePayroll"));
    }
  };

  const handleApprove = async (id) => {
    try {
      await approvePayroll(id);
      toast.success(translate("Payroll approved."));
      await loadPayrolls();
    } catch {
      // Central axios handling shows the user-facing error.
    }
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!periodStart || !periodEnd)
      return toast.error(t("WorkerPayrollManager.selectDateRange"));

    const dates = getDatesInRange(periodStart, periodEnd);
    if (dates.length === 0) {
      toast.error(t("WorkerPayrollManager.invalidDateRange"));
      return;
    }

    try {
      setValidatingAttendance(true);
      const statuses = await Promise.all(
        dates.map((date) =>
          fetchDailyStatus(
            date,
            generationProject ? { project: generationProject } : {},
          ),
        ),
      );
      const missingDates = dates.filter(
        (_date, index) =>
          isWorkingAttendanceDay(statuses[index]) &&
          getMarkedAttendanceCount(statuses[index]) === 0,
      );
      if (missingDates.length > 0) {
        setMissingAttendanceDates(missingDates);
        return;
      }

      const res = await generatePayrolls({
        period_start: periodStart,
        period_end: periodEnd,
        payment_method: paymentMethod,
        project: generationProject || null,
      });
      toast.success(res.message || "Payroll generated.");
      loadPayrolls();
    } catch (err) {
      // Central axios handling shows the user-facing error.
    } finally {
      setValidatingAttendance(false);
    }
  };

  const handleMarkPaid = async (id) => {
    setMarkPaidTarget(payrolls.find((payroll) => payroll.id === id) || { id });
  };

  const confirmMarkPaid = async () => {
    if (!markPaidTarget) return;
    try {
      await markPayrollPaid(markPaidTarget.id, todayIso());
      toast.success("Payroll marked as paid.");
      setMarkPaidTarget(null);
      loadPayrolls();
    } catch {
      // Central axios handling shows the user-facing error.
    }
  };

  const displayDate = (value) => formatDate(value) || value || "-";

  const displayMissingAttendanceDate = (value) => {
    return displayDate(value);
  };

  const openAttendanceFromValidation = () => {
    setMissingAttendanceDates([]);
    onOpenAttendance?.();
  };

  const buildPayrollReceipt = (payroll) => {
    const currency = payroll.currency || "";
    const netPay = payroll.net_pay ?? payroll.net_amount;
    const totalDeductions =
      Number(payroll.advances || 0) + Number(payroll.deductions || 0);

    return {
      title: translate("Daily Worker Payroll Receipt"),
      subtitle: payroll.project_name || "Daily worker payment",
      receiptNumber: `DWP-${String(payroll.id || "").padStart(6, "0")}`,
      receiptDate: displayDate(payroll.payment_date || payroll.period_end),
      status: payroll.is_paid ? translate("Paid") : labelize(payroll.status),
      amountLabel: "Net Payment",
      amount: netPay,
      currency,
      details: [
        { label: translate("Worker"), value: payroll.worker_name },
        { label: translate("Worker ID"), value: payroll.worker_id_code },
        { label: translate("Project"), value: payroll.project_name || translate("General") },
        {
          label: translate("Payroll Period"),
          value: translate("{{start}} to {{end}}", { "start": displayDate(payroll.period_start), "end": displayDate(payroll.period_end) }),
        },
        { label: translate("Payment Date"), value: displayDate(payroll.payment_date) },
        { label: translate("Payment Method"), value: labelize(payroll.payment_method) },
        { label: translate("Status"), value: payroll.is_paid ? translate("Paid") : labelize(payroll.status) },
        { label: translate("Recorded At"), value: formatDateTime(payroll.created_at) || "-" },
        { label: translate("Payroll ID"), value: payroll.id ? `#${payroll.id}` : "-" },
      ],
      sections: [
        {
          title: translate("Payroll Breakdown"),
          rows: [
            { label: translate("Days Worked"), value: payroll.total_days_worked || "0" },
            { label: translate("Overtime Hours"), value: payroll.total_overtime_hours || "0" },
            { label: translate("Daily Rate"), value: money(payroll.daily_rate_applied, currency) },
            { label: translate("Overtime Rate"), value: money(payroll.overtime_rate_applied, currency) },
            { label: translate("Gross Amount"), value: money(payroll.gross_amount, currency) },
            { label: translate("Advances Deducted"), value: money(payroll.advances, currency) },
            { label: translate("Other Deductions"), value: money(payroll.deductions, currency) },
            { label: translate("Total Deductions"), value: money(totalDeductions, currency) },
            { label: translate("Net Payment"), value: money(netPay, currency) },
          ],
        },
      ],
      notes: payroll.notes,
      signatures: [
        translate("Prepared By"),
        translate("Approved By"),
        "Paid By",
        "Worker Signature",
      ],
    };
  };

  const receipt = receiptPayroll ? buildPayrollReceipt(receiptPayroll) : null;

  return (
    <div className="space-y-6" dir={isRTL ? "rtl" : "ltr"}>
      {receipt && (
        <PrintableReceiptModal
          isOpen={Boolean(receiptPayroll)}
          onClose={() => setReceiptPayroll(null)}
          {...receipt}
        />
      )}
      <PayrollFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setSelectedPayroll(null);
        }}
        onSubmit={handleFormSubmit}
        payroll={selectedPayroll}
        workers={workers}
        projects={projects}
        loading={loading}
      />
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={t("WorkerPayrollManager.deletePayroll")}
        message={t("WorkerPayrollManager.deleteConfirmation", {
          name: deleteTarget?.worker_name || "",
        })}
        loading={loading}
        confirmLabel={translate("Delete")}
      />
      <ConfirmDialog
        isOpen={Boolean(markPaidTarget)}
        onClose={() => setMarkPaidTarget(null)}
        onConfirm={confirmMarkPaid}
        title={translate("Mark payroll paid")}
        message={t("WorkerPayrollManager.confirmPayment")}
        loading={loading}
        confirmLabel={translate("Mark paid")}
        destructive={false}
      />
      <MissingAttendanceModal
        isOpen={missingAttendanceDates.length > 0}
        onClose={() => setMissingAttendanceDates([])}
        onOpenAttendance={onOpenAttendance ? openAttendanceFromValidation : null}
        missingDates={missingAttendanceDates.map(displayMissingAttendanceDate)}
        t={t}
      />

      <div
        className="rounded-lg border p-6"
        style={{ backgroundColor: "var(--card)", borderColor: "var(--border)" }}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            {t("WorkerPayrollManager.title")}
          </h2>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setSelectedPayroll(null);
                setIsFormOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded px-4 py-2 text-sm font-medium text-white"
              style={{ backgroundColor: "var(--primary)" }}
            >
              <Plus className="h-4 w-4" />
              {t("WorkerPayrollManager.addPayroll")}
            </button>
          )}
        </div>
        <h3 className="text-sm font-semibold mb-2">
          {t("WorkerPayrollManager.autoGeneratePayroll")}
        </h3>
        <p className="text-sm mb-4" style={{ color: "var(--muted)" }}>
          {t("WorkerPayrollManager.autoGenerateDescription")}
        </p>

        <form
          onSubmit={handleGenerate}
          className="flex flex-wrap gap-4 items-end"
        >
          <div>
            <label
              htmlFor="worker-payroll-period-start"
              className="block text-sm mb-1"
              style={{ color: "var(--muted)" }}
            >
              {t("WorkerPayrollManager.periodStart")}
            </label>
            <CalendarDatePicker
              id="worker-payroll-period-start"
              required
              value={periodStart}
              onChange={setPeriodStart}
              module="daily_worker_payroll"
              className="rounded border px-3 py-2"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            />
          </div>
          <div>
            <label
              htmlFor="worker-payroll-period-end"
              className="block text-sm mb-1"
              style={{ color: "var(--muted)" }}
            >
              {t("WorkerPayrollManager.periodEnd")}
            </label>
            <CalendarDatePicker
              id="worker-payroll-period-end"
              required
              value={periodEnd}
              onChange={setPeriodEnd}
              module="daily_worker_payroll"
              className="rounded border px-3 py-2"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            />
          </div>
          <div>
            <label
              htmlFor="worker-payroll-payment-method"
              className="block text-sm mb-1"
              style={{ color: "var(--muted)" }}
            >
              {t("WorkerPayrollManager.defaultMethod")}
            </label>
            <select
              id="worker-payroll-payment-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="rounded border px-3 py-2"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="cash">
                {t("WorkerPayrollManager.cashOnSite")}
              </option>
              <option value="bank_transfer">
                {t("WorkerPayrollManager.bankTransfer")}
              </option>
              <option value="mobile_money">
                {t("WorkerPayrollManager.mobileMoney")}
              </option>
            </select>
          </div>
          <div>
            <label
              htmlFor="worker-payroll-project"
              className="block text-sm mb-1"
              style={{ color: "var(--muted)" }}
            >{translate("Project")}</label>
            <select
              id="worker-payroll-project"
              value={generationProject}
              onChange={(e) => setGenerationProject(e.target.value)}
              className="rounded border px-3 py-2"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="">{translate("General / no project")}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
          {canCreate && (
            <button
              type="submit"
              disabled={loading || validatingAttendance}
              className="rounded px-6 py-2 font-medium text-white transition disabled:opacity-50"
              style={{ backgroundColor: "var(--primary)" }}
            >
              {validatingAttendance
                ? t("WorkerPayrollManager.validatingAttendance")
                : loading
                ? t("WorkerPayrollManager.generating")
                : t("WorkerPayrollManager.generatePayroll")}
            </button>
          )}
        </form>
        {error && <p className="text-red-500 mt-2 text-sm">{error}</p>}
      </div>

      <div
        className="rounded-lg border"
        style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}
      >
        <div
          className="p-4 border-b"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--card)",
          }}
        >
          <h3 className="font-semibold">
            {t("WorkerPayrollManager.generatedPayrollHistory")}
          </h3>
        </div>
        <div className="hidden overflow-x-auto md:block mobile-scrollbar">
          <table className="w-full min-w-[820px] text-sm">
            <thead
              className="uppercase text-xs"
              style={{ backgroundColor: "var(--hover)", color: "var(--muted)" }}
            >
              <tr>
                <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {t("WorkerPayrollManager.worker")}
                </th>
                <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {t("WorkerPayrollManager.period")}
                </th>
                <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {t("WorkerPayrollManager.daysWorked")}
                </th>
                <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {t("WorkerPayrollManager.grossNet")}
                </th>
                <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {t("WorkerPayrollManager.status")}
                </th>
                <th className={`px-4 py-3 font-medium ${textAlignment}`}>
                  {t("WorkerPayrollManager.actions")}
                </th>
              </tr>
            </thead>
            <tbody
              className="divide-y"
              style={{ borderColor: "var(--border)" }}
            >
              {payrolls.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center py-6"
                    style={{ color: "var(--muted)" }}
                  >
                    {t("WorkerPayrollManager.noPayrolls")}
                  </td>
                </tr>
              )}
              {payrolls.map((pay) => (
                <tr key={pay.id}>
                  <td className={`px-4 py-3 ${textAlignment}`}>
                    <div className="font-medium">{pay.worker_name}</div>
                    <div className="text-xs" style={{ color: "var(--muted)" }}>
                      {pay.worker_id_code}
                    </div>
                  </td>
                  <td className={`px-4 py-3 ${textAlignment}`}>
                    {displayDate(pay.period_start)} {t("to")}{" "}
                    {displayDate(pay.period_end)}
                  </td>
                  <td className={`px-4 py-3 ${textAlignment}`}>
                    {pay.total_days_worked} {t("WorkerPayrollManager.days")}
                    <br />
                    <span className="text-xs" style={{ color: "var(--muted)" }}>
                      + {pay.total_overtime_hours}{" "}
                      {t("WorkerPayrollManager.overtime")}
                    </span>
                  </td>
                  <td className={`px-4 py-3 ${textAlignment}`}>
                    <div>
                      {pay.gross_amount} {pay.currency}
                    </div>
                    <div
                      className="font-bold"
                      style={{ color: "var(--success)" }}
                    >
                      {pay.net_pay} {pay.currency}
                    </div>
                    {(Number(pay.advances) > 0 ||
                      Number(pay.deductions) > 0) && (
                      <div
                        className="text-xs"
                        style={{ color: "var(--muted)" }}
                      >
                        {t("WorkerPayrollManager.deductions")}:{" "}
                        {(
                          Number(pay.advances) + Number(pay.deductions)
                        ).toFixed(2)}
                      </div>
                    )}
                  </td>
                  <td className={`px-4 py-3 ${textAlignment}`}>
                    {pay.is_paid ? (
                      <span className="px-2 py-1 rounded bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 text-xs">
                        {t("WorkerPayrollManager.paidOn")}{" "}
                        {displayDate(pay.payment_date)}
                      </span>
                    ) : (
                      <span className="px-2 py-1 rounded bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300 text-xs">
                        {t(`WorkerPayrollManager.modal.${pay.status}`)}
                      </span>
                    )}
                  </td>
                  <td className={`px-4 py-3 ${textAlignment}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => setReceiptPayroll(pay)}
                        className="rounded border p-2"
                        style={{ borderColor: "var(--border)" }}
                        title={translate("Print receipt")}
                        aria-label={translate("Print payroll receipt")}
                      >
                        <Printer className="h-4 w-4" />
                      </button>
                      {canUpdate && !pay.is_paid && pay.status === "draft" && (
                        <button
                          onClick={() => handleApprove(pay.id)}
                          className="rounded border px-2 py-1 text-xs font-medium"
                          style={{ borderColor: "var(--border)" }}
                        >
                          {t("WorkerPayrollManager.approve")}
                        </button>
                      )}
                      {canUpdate && !pay.is_paid && (
                        <button
                          onClick={() => handleMarkPaid(pay.id)}
                          className="rounded border px-2 py-1 text-xs font-medium text-blue-600"
                          style={{ borderColor: "var(--border)" }}
                        >
                          {t("WorkerPayrollManager.markPaid")}
                        </button>
                      )}
                      {canUpdate && (
                        <button
                          onClick={() => handleEdit(pay)}
                          className="rounded border p-2"
                          style={{ borderColor: "var(--border)" }}
                          title={t("WorkerPayrollManager.editPayroll")}
                          aria-label={t("WorkerPayrollManager.editPayroll")}
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDelete(pay)}
                          className="rounded border p-2 text-red-600"
                          style={{ borderColor: "var(--border)" }}
                          title={t("WorkerPayrollManager.deletePayroll")}
                          aria-label={t("WorkerPayrollManager.deletePayroll")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          <div className="divide-y divide-[var(--border)] md:hidden">
            {payrolls.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm" style={{ color: "var(--muted)" }}>
                {t("WorkerPayrollManager.noPayrolls")}
              </div>
            ) : (
              payrolls.map((pay) => (
                <article key={pay.id} className="grid gap-4 p-4">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words text-base font-semibold">
                        {pay.worker_name}
                      </h3>
                      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
                        {pay.worker_id_code}
                      </p>
                    </div>
                    {pay.is_paid ? (
                      <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700 dark:bg-green-900 dark:text-green-300">
                        {t("WorkerPayrollManager.paidOn")} {displayDate(pay.payment_date)}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-semibold text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300">
                        {t(`WorkerPayrollManager.modal.${pay.status}`)}
                      </span>
                    )}
                  </div>

                  <dl className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
                        {t("WorkerPayrollManager.period")}
                      </dt>
                      <dd className="mt-1 text-sm font-medium">
                        {displayDate(pay.period_start)} {t("to")} {displayDate(pay.period_end)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
                        {t("WorkerPayrollManager.daysWorked")}
                      </dt>
                      <dd className="mt-1 text-sm font-medium">
                        {pay.total_days_worked} {t("WorkerPayrollManager.days")} + {pay.total_overtime_hours} {t("WorkerPayrollManager.overtime")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Gross")}</dt>
                      <dd className="mt-1 text-sm font-medium">
                        {pay.gross_amount} {pay.currency}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{translate("Net")}</dt>
                      <dd className="mt-1 text-sm font-bold" style={{ color: "var(--success)" }}>
                        {pay.net_pay} {pay.currency}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
                    <button
                      onClick={() => setReceiptPayroll(pay)}
                      className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium"
                      style={{ borderColor: "var(--border)" }}
                      type="button"
                    >
                      <Printer className="h-4 w-4" />{translate("Print")}</button>
                    {canUpdate && !pay.is_paid && pay.status === "draft" && (
                      <button
                        onClick={() => handleApprove(pay.id)}
                        className="h-12 rounded-xl border px-3 text-sm font-medium"
                        style={{ borderColor: "var(--border)" }}
                        type="button"
                      >
                        {t("WorkerPayrollManager.approve")}
                      </button>
                    )}
                    {canUpdate && !pay.is_paid && (
                      <button
                        onClick={() => handleMarkPaid(pay.id)}
                        className="h-12 rounded-xl border px-3 text-sm font-medium text-blue-600"
                        style={{ borderColor: "var(--border)" }}
                        type="button"
                      >
                        {t("WorkerPayrollManager.markPaid")}
                      </button>
                    )}
                    {canUpdate && (
                      <button
                        onClick={() => handleEdit(pay)}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium"
                        style={{ borderColor: "var(--border)" }}
                        type="button"
                      >
                        <Edit2 className="h-4 w-4" />
                        {t("WorkerPayrollManager.editPayroll")}
                      </button>
                    )}
                    {canDelete && (
                      <button
                        onClick={() => handleDelete(pay)}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium text-red-600"
                        style={{ borderColor: "var(--border)" }}
                        type="button"
                      >
                        <Trash2 className="h-4 w-4" />
                        {t("WorkerPayrollManager.deletePayroll")}
                      </button>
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

function MissingAttendanceModal({
  isOpen,
  onClose,
  onOpenAttendance,
  missingDates,
  t,
}) {
  useLanguage();
  const firstMissingDate = missingDates[0];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t("WorkerPayrollManager.attendanceValidationTitle")}
      size="md"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-2">
            <p className="text-sm font-medium">{translate("Attendance has not been recorded for")}{" "}{firstMissingDate}{translate(". Please complete attendance before generating payroll.")}</p>
            {missingDates.length > 1 && (
              <p className="text-sm leading-6">
                {missingDates.length}{" "}{translate("working days are missing attendance.")}</p>
            )}
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold">
            {t("WorkerPayrollManager.missingAttendanceDates")}
          </p>
          <ul className="max-h-56 space-y-2 overflow-y-auto rounded-lg border p-3 text-sm" style={{ borderColor: "var(--border)" }}>
            {missingDates.map((date) => (
              <li
                key={date}
                className="rounded bg-[var(--hover)] px-3 py-2 font-medium"
              >
                {date}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 rounded-lg px-4 py-2 text-sm font-medium"
            style={{ backgroundColor: "var(--hover)", color: "var(--text)" }}
          >
            {t("WorkerPayrollManager.modal.close")}
          </button>
          {onOpenAttendance && (
            <button
              type="button"
              onClick={onOpenAttendance}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white"
              style={{ backgroundColor: "var(--primary)" }}
            >
              <CalendarCheck className="h-4 w-4" />
              {t("WorkerPayrollManager.goToAttendance")}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

const emptyPayroll = {
  worker: "",
  project: "",
  period_start: "",
  period_end: "",
  daily_rate_applied: "",
  overtime_rate_applied: "",
  deductions: "0",
  status: "draft",
  payment_method: "cash",
  payment_date: "",
  notes: "",
};

function PayrollFormModal({
  isOpen,
  onClose,
  onSubmit,
  payroll,
  workers,
  projects,
  loading,
}) {
  const { t } = useLanguage();
  const [formData, setFormData] = useState(emptyPayroll);
  const [error, setError] = useState("");

  useEffect(() => {
    if (payroll) {
      setFormData({
        ...emptyPayroll,
        ...payroll,
        project: payroll.project || "",
        payment_date: payroll.payment_date || "",
      });
    } else {
      setFormData(emptyPayroll);
    }
    setError("");
  }, [payroll, isOpen]);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === "worker" && !payroll) {
      const worker = workers.find((item) => String(item.id) === value);
      setFormData((prev) => ({
        ...prev,
        worker: value,
        daily_rate_applied: worker?.daily_rate || prev.daily_rate_applied,
        overtime_rate_applied:
          worker?.overtime_hourly_rate || prev.overtime_rate_applied,
        currency: worker?.currency || prev.currency,
      }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleDateChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const payload = {
      ...formData,
      project: formData.project || null,
      payment_date: formData.payment_date || null,
      daily_rate_applied: formData.daily_rate_applied || undefined,
      overtime_rate_applied: formData.overtime_rate_applied || undefined,
    };
    try {
      await onSubmit(payload);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, t("WorkerPayrollManager.modal.errorMessage")));
    }
  };

  const inputClass =
    "min-h-12 w-full rounded border px-3 py-3 text-base outline-none sm:text-sm";
  const inputStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--bg)",
    color: "var(--text)",
  };

  return (
    <div className="mobile-modal-surface fixed inset-0 z-50 flex bg-black/50">
      <div
        className="mobile-modal-panel flex w-full max-w-3xl flex-col overflow-hidden rounded-lg border shadow-lg"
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
            {payroll
              ? t("WorkerPayrollManager.modal.editPayroll")
              : t("WorkerPayrollManager.modal.addPayroll")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center justify-center rounded border px-3 py-1 text-sm"
            style={{ borderColor: "var(--border)" }}
          >
            {t("WorkerPayrollManager.modal.close")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="mobile-modal-content space-y-4 p-4">
            {error && (
              <p className="rounded bg-red-500/10 px-3 py-2 text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label={t("WorkerPayrollManager.modal.worker")}>
              <select
                required
                name="worker"
                value={formData.worker}
                onChange={handleChange}
                disabled={Boolean(payroll)}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">
                  {t("WorkerPayrollManager.modal.selectWorker")}
                </option>
                {workers.map((worker) => (
                  <option key={worker.id} value={worker.id}>
                    {worker.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("WorkerPayrollManager.modal.project")}>
              <select
                name="project"
                value={formData.project || ""}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">
                  {t("WorkerPayrollManager.modal.noProject")}
                </option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("WorkerPayrollManager.modal.periodStart")}>
              <CalendarDatePicker
                required
                name="period_start"
                value={formData.period_start}
                onChange={(value) => handleDateChange("period_start", value)}
                module="daily_worker_payroll"
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={t("WorkerPayrollManager.modal.periodEnd")}>
              <CalendarDatePicker
                required
                name="period_end"
                value={formData.period_end}
                onChange={(value) => handleDateChange("period_end", value)}
                module="daily_worker_payroll"
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={t("WorkerPayrollManager.modal.dailyRate")}>
              <input
                type="number"
                min="0"
                step="0.01"
                name="daily_rate_applied"
                value={formData.daily_rate_applied}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={t("WorkerPayrollManager.modal.overtimeRate")}>
              <input
                type="number"
                min="0"
                step="0.01"
                name="overtime_rate_applied"
                value={formData.overtime_rate_applied}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={t("WorkerPayrollManager.modal.deductions")}>
              <input
                type="number"
                min="0"
                step="0.01"
                name="deductions"
                value={formData.deductions}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <Field label={t("WorkerPayrollManager.modal.status")}>
              <select
                name="status"
                value={formData.status}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              >
                <option value="draft">
                  {t("WorkerPayrollManager.modal.draft")}
                </option>
                <option value="approved">
                  {t("WorkerPayrollManager.modal.approved")}
                </option>
                <option value="paid">
                  {t("WorkerPayrollManager.modal.paid")}
                </option>
              </select>
            </Field>
            <Field label={t("WorkerPayrollManager.modal.paymentMethod")}>
              <select
                name="payment_method"
                value={formData.payment_method}
                onChange={handleChange}
                className={inputClass}
                style={inputStyle}
              >
                <option value="cash">
                  {t("WorkerPayrollManager.modal.cash")}
                </option>
                <option value="bank_transfer">
                  {t("WorkerPayrollManager.modal.bankTransfer")}
                </option>
                <option value="mobile_money">
                  {t("WorkerPayrollManager.modal.mobileMoney")}
                </option>
                <option value="check">
                  {t("WorkerPayrollManager.modal.check")}
                </option>
              </select>
            </Field>
            <Field label={t("WorkerPayrollManager.modal.paymentDate")}>
              <CalendarDatePicker
                name="payment_date"
                value={formData.payment_date || ""}
                onChange={(value) => handleDateChange("payment_date", value)}
                module="daily_worker_payroll"
                className={inputClass}
                style={inputStyle}
              />
            </Field>
            <div className="md:col-span-2">
              <Field label={t("WorkerPayrollManager.modal.notes")}>
                <textarea
                  name="notes"
                  value={formData.notes || ""}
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
            >
              {t("WorkerPayrollManager.modal.cancel")}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-12 rounded px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              style={{ backgroundColor: "var(--primary)" }}
            >
              {loading
                ? t("WorkerPayrollManager.modal.saving")
                : t("WorkerPayrollManager.modal.savePayroll")}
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

export default WorkerPayrollManager;
