import { translate } from "../../i18n";
import { useState, useEffect } from "react";
import { X, Save, DollarSign, User, Calendar, Building2 } from "lucide-react";
import PermissionWrapper from "../../auth/PermissionWrapper";
import Button from "../../components/ui/Button";
import { useLanguage } from "../../hooks/useLanguage";
import { getFriendlyErrorMessage } from "../../utils/apiErrors";
import CalendarDatePicker from "../../components/common/CalendarDatePicker";
import InlineAlert from "../../components/common/InlineAlert";
import {
  fieldControlClass,
  fieldControlErrorClass,
  fieldErrorClass,
  fieldLabelClass,
  RequiredMark,
  textareaControlClass,
} from "../../components/ui/formStyles.jsx";
import ExpenseContractSelector from "./ExpenseContractSelector";

const RTL_LANGS = ["dr", "ps", "fa", "dar", "prs"];

const PROJECT_EXPENSE_CATEGORIES = [
  ["general", "general"],
  ["construction", "construction"],
  ["material", "material"],
  ["staff_salary", "staffSalary"],
  ["daily_wage", "dailyWage"],
  ["equipment", "equipment"],
  ["utility", "utility"],
  ["contract_payment", "contractPayment"],
  ["other", "other"],
];

const OFFICE_EXPENSE_CATEGORIES = [
  ["office_rent", "officeRent"],
  ["utilities", "utilities"],
  ["internet", "internet"],
  ["office_supplies", "officeSupplies"],
  ["staff_meals", "staffMeals"],
  ["transportation", "transportation"],
  ["fuel", "fuel"],
  ["cleaning", "cleaning"],
  ["maintenance", "maintenance"],
  ["equipment", "equipment"],
  ["software_subscriptions", "softwareSubscriptions"],
  ["salaries", "salaries"],
  ["miscellaneous", "miscellaneous"],
];

export default function ExpenseEdit({
  expense,
  isOpen,
  onClose,
  onSave,
  projects = [],
  contracts = [],
}) {
  const { t, lang } = useLanguage();
  const isRTL = RTL_LANGS.includes(lang);

  const [formData, setFormData] = useState({
    description: "",
    expense_date: "",
    amount_usd: "",
    amount_afn: "",
    exchange_rate: "",
    paid_to: "",
    expense_scope: "project",
    expense_type: "general",
    project: "",
    contract: "",
    remarks: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState({});

  // Initialize form when expense changes
  useEffect(() => {
    if (expense) {
      setFormData({
        description: expense.description || "",
        expense_date: expense.expense_date?.split("T")[0] || "",
        amount_usd: expense.amount_usd || "0.00",
        amount_afn: expense.amount_afn || "0.00",
        exchange_rate: expense.exchange_rate || "68.20",
        paid_to: expense.paid_to || "",
        expense_scope: expense.expense_scope || "project",
        expense_type: expense.expense_type || "general",
        project: expense.project || "",
        contract: expense.contract || "",
        remarks: expense.remarks || "",
      });
      setErrors({});
    }
  }, [expense]);

  if (!isOpen || !expense) return null;
  const projectLabel =
    formData.expense_scope === "office" ? "Office" : expense.project_name || "-";
  const approvalNotice = expense.approval_status === "approved";
  const controlClass = (hasError = false, extra = "") =>
    `${fieldControlClass} ${hasError ? fieldControlErrorClass : ""} ${extra}`;

  const handleChange = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
      ...(field === "expense_scope" && value === "office"
        ? { project: "", contract: "", expense_type: "office_rent" }
        : {}),
      ...(field === "expense_scope" && value === "project"
        ? { expense_type: "general" }
        : {}),
      ...(field === "project" ? { contract: "" } : {}),
    }));
    // Clear error for this field
    if (errors[field]) {
      setErrors((prev) => ({
        ...prev,
        [field]: null,
        ...(field === "expense_scope" ? { project: null, contract: null } : {}),
        ...(field === "project" ? { contract: null } : {}),
      }));
    }
  };

  const validateForm = () => {
    const newErrors = {};

    if (!formData.description?.trim()) {
      newErrors.description = t("ExpenseEdit.descriptionRequired");
    }
    if (!formData.expense_date) {
      newErrors.expense_date = t("ExpenseEdit.dateRequired");
    }
    const usd = Number(formData.amount_usd || 0);
    const afn = Number(formData.amount_afn || 0);
    if (usd <= 0 && afn <= 0) {
      newErrors.amount = t("ExpenseEdit.amountRequired");
    }
    if (usd > 0 && afn > 0) {
      newErrors.amount = "Enter the amount in either USD or AFN, not both.";
    }
    if (formData.expense_scope === "project" && !formData.project) {
      newErrors.project = t("ExpenseEdit.projectRequired");
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) return;

    setIsSubmitting(true);

    try {
      // Calculate totals based on exchange rate
      const usd = parseFloat(formData.amount_usd) || 0;
      const afn = parseFloat(formData.amount_afn) || 0;
      const rate = parseFloat(formData.exchange_rate) || 68.2;

      const totalUsd = usd + afn / rate;
      const totalAfn = afn + usd * rate;

      const updatedExpense = {
        ...expense,
        ...formData,
        project: formData.expense_scope === "office" ? null : formData.project,
        contract:
          formData.expense_scope === "office"
            ? null
            : formData.contract || null,
        amount_usd: usd.toFixed(2),
        amount_afn: afn.toFixed(2),
        exchange_rate: rate.toFixed(4),
        total_usd: totalUsd.toFixed(2),
        total_afn: totalAfn.toFixed(2),
      };

      await onSave?.(updatedExpense);
      onClose();
    } catch (error) {
      setErrors({
        ...(error?.validationErrors || {}),
        submit: getFriendlyErrorMessage(error, t("ExpenseEdit.saveFailed")),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 z-40 transition-opacity"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="mobile-modal-surface fixed inset-0 z-50 flex">
        <div
          dir={isRTL ? "rtl" : "ltr"}
          className="mobile-modal-panel relative w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-2xl"
        >
          {/* Header */}
          <div className="mobile-modal-header sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg)]/80 backdrop-blur-sm px-6 py-4">
            <div>
              <h2 className="text-xl font-semibold text-[var(--text)]">
                {t("ExpenseEdit.title")}
              </h2>
              <p className="text-sm text-[var(--muted)] mt-0.5">
                #{expense.serial_number} • {projectLabel}
              </p>
            </div>
            <button
              onClick={onClose}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)] transition-colors sm:h-10 sm:w-10"
              aria-label={translate("Close")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="mobile-modal-content p-6 space-y-6">
            {approvalNotice && (
              <InlineAlert type="info">{translate("Financial changes to this approved expense will be sent for approval. The current approved values stay unchanged until the request is approved.")}</InlineAlert>
            )}
            {/* Description */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.description")} <RequiredMark />
              </label>
              <textarea
                value={formData.description}
                onChange={(e) => handleChange("description", e.target.value)}
                rows={3}
                className={`${textareaControlClass} ${
                  errors.description ? fieldControlErrorClass : ""
                }`}
                placeholder={t("ExpenseEdit.enterDescription")}
              />
              {errors.description && (
                <p className={fieldErrorClass}>{errors.description}</p>
              )}
            </div>

            {/* Date */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.expenseDate")} <RequiredMark />
              </label>
              <div className="relative">
                <Calendar className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted)]" />
                <CalendarDatePicker
                  value={formData.expense_date}
                  onChange={(value) => handleChange("expense_date", value)}
                  module="expenses"
                  className="ps-10"
                />
              </div>
              {errors.expense_date && (
                <p className={fieldErrorClass}>{errors.expense_date}</p>
              )}
            </div>

            {/* Amounts */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={fieldLabelClass}>
                  {t("ExpenseEdit.amountUsd")}
                </label>
                <div className="relative">
                  <DollarSign className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted)]" />
                  <input
                    type="number"
                    step="0.01"
                    value={formData.amount_usd}
                    onChange={(e) => handleChange("amount_usd", e.target.value)}
                    className={controlClass(errors.amount, "ps-10")}
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div>
                <label className={fieldLabelClass}>
                  {t("ExpenseEdit.amountAfn")}
                </label>
                <div className="relative">
                  <span className="absolute start-3 top-1/2 -translate-y-1/2 text-[var(--muted)] font-medium">
                    ؋
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.amount_afn}
                    onChange={(e) => handleChange("amount_afn", e.target.value)}
                    className={controlClass(errors.amount, "ps-10")}
                    placeholder="0.00"
                  />
                </div>
              </div>
            </div>
            {errors.amount && (
              <p className={fieldErrorClass}>{errors.amount}</p>
            )}

            {/* Exchange Rate */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.exchangeRate")}
              </label>
              <input
                type="number"
                step="0.0001"
                value={formData.exchange_rate}
                onChange={(e) => handleChange("exchange_rate", e.target.value)}
                className={fieldControlClass}
                placeholder="68.2000"
              />
            </div>

            {/* Paid To */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.paidTo")}
              </label>
              <div className="relative">
                <User className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted)]" />
                <input
                  type="text"
                  value={formData.paid_to}
                  onChange={(e) => handleChange("paid_to", e.target.value)}
                  className={`${fieldControlClass} ps-10`}
                  placeholder={t("ExpenseEdit.paidToPlaceholder")}
                />
              </div>
            </div>

            {/* Expense Scope */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.expenseType")}
              </label>
              <div className="relative">
                <Building2 className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted)]" />
                <select
                  value={formData.expense_scope}
                  onChange={(e) => handleChange("expense_scope", e.target.value)}
                  className={`${fieldControlClass} ps-10`}
                >
                  <option value="project">{t("ExpenseEdit.projectExpense")}</option>
                  <option value="office">{t("ExpenseEdit.officeExpense")}</option>
                </select>
              </div>
            </div>

            {/* Category */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.category")}
              </label>
              <select
                value={formData.expense_type}
                onChange={(e) => handleChange("expense_type", e.target.value)}
                className={fieldControlClass}
              >
                {(formData.expense_scope === "office"
                  ? OFFICE_EXPENSE_CATEGORIES
                  : PROJECT_EXPENSE_CATEGORIES
                ).map(([value, labelKey]) => (
                  <option key={value} value={value}>
                    {t(`ExpenseEdit.${labelKey}`)}
                  </option>
                ))}
              </select>
            </div>

            {formData.expense_scope === "project" && (
              <div>
                <label className={fieldLabelClass}>
                  {t("ExpenseEdit.project")} <RequiredMark />
                </label>
                <select
                  value={formData.project}
                  onChange={(e) => handleChange("project", e.target.value)}
                  className={controlClass(errors.project)}
                >
                  <option value="">{t("ExpenseEdit.selectProject")}</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
                {errors.project && (
                  <p className={fieldErrorClass}>{errors.project}</p>
                )}
              </div>
            )}

            {formData.expense_scope === "project" && (
              <ExpenseContractSelector
                contracts={contracts}
                value={formData.contract}
                projectId={formData.project}
                onChange={(value, contractProjectId) => {
                  if (
                    contractProjectId &&
                    String(contractProjectId) !== String(formData.project)
                  ) {
                    handleChange("project", String(contractProjectId));
                  }
                  handleChange("contract", value);
                }}
                error={errors.contract}
                selectedFallback={
                  expense.contract
                    ? {
                        id: expense.contract,
                        contract_number: expense.contract_number,
                        title: expense.contract_title || expense.contract_label,
                        project: expense.project,
                      }
                    : null
                }
              />
            )}

            {/* Remarks */}
            <div>
              <label className={fieldLabelClass}>
                {t("ExpenseEdit.remarks")}
              </label>
              <textarea
                value={formData.remarks}
                onChange={(e) => handleChange("remarks", e.target.value)}
                rows={2}
                className={textareaControlClass}
                placeholder={t("ExpenseEdit.remarksPlaceholder")}
              />
            </div>

            {/* Error Message */}
            {errors.submit && (
              <InlineAlert type="error">{errors.submit}</InlineAlert>
            )}
            </div>

            {/* Actions */}
            <div className="mobile-modal-footer flex items-center justify-end gap-3 border-t border-[var(--border)] px-6 py-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-6 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
              >
                {t("ExpenseEdit.cancel")}
              </button>
              <PermissionWrapper
                permissions={["expenses.update", "expenses.update_own"]}
                fallback={
                  <Button
                    type="submit"
                    variant="primary"
                    disabled
                    title={t("ExpenseEdit.noPermission")}
                  >
                    {t("ExpenseEdit.updateExpense")}
                  </Button>
                }
              >
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-6 py-2.5 text-sm font-medium text-white hover:bg-[var(--primary)]/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <Save className="h-4 w-4" />
                  {isSubmitting
                    ? t("ExpenseEdit.saving")
                    : approvalNotice
                      ? translate("Submit for Approval")
                      : t("ExpenseEdit.saveChanges")}
                </button>
              </PermissionWrapper>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
