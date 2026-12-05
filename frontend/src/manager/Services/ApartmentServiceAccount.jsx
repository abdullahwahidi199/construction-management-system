import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { useEffect, useState } from "react";
import { CreditCard, FileText, Loader2, WalletCards } from "lucide-react";

import instance from "../../api/axiosInstance";
import "./ServicesCompact.css";


const money = (value, currency = "AFN") =>
  `${Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;

function Status({ value }) {
  useLanguage();
  const styles = {
    PAID: "bg-emerald-500/10 text-emerald-600",
    PARTIAL: "bg-amber-500/10 text-amber-600",
    UNPAID: "bg-rose-500/10 text-rose-600",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${styles[value] || "bg-[var(--hover)]"}`}>
      {value === "PARTIAL" ? translate("Partial") : value === "PAID" ? translate("Paid") : translate("Unpaid")}
    </span>
  );
}

export default function ApartmentServiceAccount({ apartmentId }) {
  useLanguage();
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    instance
      .get("services/charges/apartment-account/", {
        params: { apartment: apartmentId },
        skipGlobalErrorToast: true,
      })
      .then((response) => {
        if (!cancelled) setAccount(response.data);
      })
      .catch(() => {
        if (!cancelled) setAccount(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [apartmentId]);

  if (loading) {
    return <div className="mt-3 flex justify-center rounded-lg border border-[var(--border)] p-4"><Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" /></div>;
  }
  if (!account) return null;

  const currencies = Object.entries(account.totals || {});
  return (
    <section className="services-compact mt-3 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center gap-2 border-b border-[var(--border)] p-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--primary)]"><WalletCards className="h-4 w-4" /></span>
        <div><h4 className="font-extrabold text-[var(--text)]">{translate("Service Account")}</h4><p className="text-xs text-[var(--muted)]">{translate("Monthly service charges and collection history")}</p></div>
      </div>
      <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md bg-[var(--hover)] p-2"><span className="text-xs text-[var(--muted)]">{translate("Default fee")}</span><b className="mt-0.5 block">{account.setting ? money(account.setting.default_fee, account.setting.currency) : translate("Not configured")}</b></div>
        {currencies.flatMap(([currency, totals]) => [
          <div key={`${currency}-charged`} className="rounded-md bg-[var(--hover)] p-2"><span className="text-xs text-[var(--muted)]">{translate("Total charged")}</span><b className="mt-0.5 block">{money(totals.charged, currency)}</b></div>,
          <div key={`${currency}-paid`} className="rounded-md bg-emerald-500/10 p-2"><span className="text-xs text-emerald-700">{translate("Total paid")}</span><b className="mt-0.5 block">{money(totals.paid, currency)}</b></div>,
          <div key={`${currency}-outstanding`} className="rounded-md bg-rose-500/10 p-2"><span className="text-xs text-rose-700">{translate("Outstanding")}</span><b className="mt-0.5 block">{money(totals.outstanding, currency)}</b></div>,
        ])}
      </div>
      <div className="overflow-x-auto border-t border-[var(--border)]">
        <table className="w-full min-w-[650px] text-sm"><thead className="bg-[var(--hover)] text-start text-xs uppercase text-[var(--muted)]"><tr><th className="p-3">{translate("Period")}</th><th className="p-3 text-end">{translate("Charged")}</th><th className="p-3 text-end">{translate("Paid")}</th><th className="p-3 text-end">{translate("Remaining")}</th><th className="p-3">{translate("Status")}</th></tr></thead><tbody>{(account.charges || []).map((charge) => <tr key={charge.id} className="border-t border-[var(--border)]"><td className="p-3">{charge.period_start} – {charge.period_end}</td><td className="p-3 text-end">{money(charge.amount, charge.currency)}</td><td className="p-3 text-end">{money(charge.total_paid, charge.currency)}</td><td className="p-3 text-end font-bold">{money(charge.remaining_amount, charge.currency)}</td><td className="p-3"><Status value={charge.payment_status} /></td></tr>)}</tbody></table>
        {!account.charges?.length && <div className="flex items-center justify-center gap-2 p-4 text-sm text-[var(--muted)]"><FileText className="h-4 w-4" />{translate("No service charges yet.")}</div>}
      </div>
      {Boolean(account.payments?.length) && <details className="border-t border-[var(--border)] p-3"><summary className="cursor-pointer text-sm font-bold text-[var(--primary)]">{translate("Payment details (")}{account.payments.length})</summary><div className="mt-2 space-y-1.5">{account.payments.map((payment) => <div key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-[var(--hover)] p-2 text-sm"><CreditCard className="h-3.5 w-3.5 text-[var(--muted)]" /><b>{payment.receipt_number}</b><span>{payment.payment_date}</span><span>{translate(payment.payment_method_display)}</span><b className="ms-auto">{money(payment.amount, payment.currency)}</b></div>)}</div></details>}
    </section>
  );
}

