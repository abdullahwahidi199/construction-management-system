import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useState } from "react";
import instance from "../../api/axiosInstance";
import Modal from "../../components/common/Modal";
import Button from "../../components/ui/Button";
import { controlClass, Field } from "./ExpenseAllocationEditor";
import { errorMessage } from "./expenseAllocation";

export default function ServiceExpenseCategories({ categories, onClose, onChanged }) {
  useLanguage();
  const blank = { name: "", description: "", is_active: true };
  const [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const { id, name, description, is_active } = draft;
      if (id) await instance.patch(`services/expense-categories/${id}/`, { name, description, is_active });
      else await instance.post("services/expense-categories/", { name, description, is_active });
      setDraft(blank); await onChanged();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return <Modal isOpen onClose={() => !busy && onClose()} title={translate("Manage expense categories")} size="lg">
    <div className="mb-5 max-h-64 space-y-2 overflow-y-auto">{categories.map((c) => <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3 text-sm"><div><b>{translate(c.name)}</b><p className="text-xs text-[var(--muted)]">{c.is_active ? translate("Active") : translate("Inactive")}{c.description ? ` · ${c.description}` : ""}</p></div><Button size="sm" variant="secondary" disabled={busy} onClick={() => setDraft(c)}>{translate("Edit")}</Button></div>)}</div>
    <form onSubmit={save} className="space-y-3 border-t border-[var(--border)] pt-4"><h3 className="font-semibold">{draft.id ? translate("Edit category") : translate("New category")}</h3>{error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      <Field label={translate("Category name")}><input className={controlClass} required maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
      <Field label={translate("Category description")}><textarea className={controlClass} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} />{translate("Active category")}</label>
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={() => setDraft(blank)}>{translate("Clear")}</Button><Button type="submit" disabled={busy}>{busy ? translate("Saving…") : translate("Save category")}</Button></div>
    </form>
  </Modal>;
}
