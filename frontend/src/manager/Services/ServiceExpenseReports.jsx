import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { CircleDollarSign, Wallet, CreditCard, Clock, Layers, TrendingUp } from "lucide-react";
import Card from "../../components/ui/Card";
import { money } from "./expenseAllocation";

export function ServiceFinancialSummary({ report, currency = "AFN" }) {
  useLanguage();
  const entries = Object.entries(report?.totals || {});
  if (!entries.length) entries.push([currency, {}]);
  const metrics = [
    ["collected", translate("Service payments collected"), Wallet, "text-blue-600"],
    ["expenses", translate("Total service expenses"), CircleDollarSign, "text-[var(--text)]"],
    ["paid", translate("Actual expense payments"), CreditCard, "text-emerald-600"],
    ["outstanding", translate("Outstanding expenses"), Clock, "text-amber-600"],
    ["balance", translate("Remaining service balance"), TrendingUp, "text-[var(--primary)]"],
    ["unallocated", translate("Unallocated expenses"), Layers, "text-violet-600"],
  ];
  return <div className="space-y-3">{entries.map(([unit, values]) => <div key={unit}>{entries.length > 1 && <h3 className="mb-2 text-sm font-bold">{unit}</h3>}<div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">{metrics.map(([key, title, Icon, color]) => <Card key={key} contentClassName="p-3"><div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-[var(--muted)]">{title}</span><Icon size={16} className={color} /></div><p className={`mt-2 break-words text-base font-bold tabular-nums sm:text-lg ${color}`}>{money(values[key], unit)}</p></Card>)}</div></div>)}</div>;
}

function Breakdown({ title, rows, type }) {
  useLanguage();
  return <Card title={title}><div className="overflow-x-auto"><table className="w-full min-w-[350px] text-start text-sm"><thead className="text-xs text-[var(--muted)]"><tr><th className="p-2">{translate("Name")}</th>{type === "project" && <><th className="p-2 text-end">{translate("Project level")}</th><th className="p-2 text-end">{translate("Apartment level")}</th></>}<th className="p-2 text-end">{translate("Amount")}</th></tr></thead><tbody>{rows.map((row) => <tr key={`${row.id}-${row.currency}`} className="border-t border-[var(--border)]"><td className="p-2 font-medium">{type === "category" ? translate(row.name) : row.name}{row.project_name && <span className="block text-xs text-[var(--muted)]">{row.project_name}</span>}</td>{type === "project" && <><td className="whitespace-nowrap p-2 text-end tabular-nums">{money(row.project_level, row.currency)}</td><td className="whitespace-nowrap p-2 text-end tabular-nums">{money(row.apartment_level, row.currency)}</td></>}<td className="whitespace-nowrap p-2 text-end font-semibold tabular-nums">{money(row.amount, row.currency)}</td></tr>)}</tbody></table>{!rows.length && <p className="p-5 text-center text-sm text-[var(--muted)]">{translate("No expenses in this selection.")}</p>}</div></Card>;
}

export default function ServiceExpenseReports({ report }) {
  useLanguage();
  return <div className="space-y-4"><p className="rounded-lg bg-[var(--hover)] p-3 text-xs leading-5 text-[var(--muted)]">{translate("Each matching expense contributes its full amount once to the overview and category report. Project and apartment reports show the attributed shares. Cash balance uses collection, payment and reversal dates within the selected range. Currencies remain separate.")}</p>
    <Breakdown title={translate("Expenses by category")} rows={report?.by_category || []} type="category" />
    <Breakdown title={translate("Expenses by project")} rows={report?.by_project || []} type="project" />
    <Breakdown title={translate("Expenses by apartment")} rows={report?.by_apartment || []} />
  </div>;
}
