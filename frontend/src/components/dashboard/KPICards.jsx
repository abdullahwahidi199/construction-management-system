import { translate } from "../../i18n";
// components/dashboard/KPICards.jsx

import { Building2, ReceiptText, WalletCards } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";

const formatCurrency = (val, currency = "USD") => {
  if (val === null || val === undefined) return "0";
  const num = parseFloat(val);
  if (Number.isNaN(num)) return "0";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
};

const currencyBreakdown = (usd, afn) =>
  `USD: $${formatCurrency(usd)}
AFN: ${formatCurrency(afn)}`;

function KPICard({
  icon,
  label,
  value,
  sub,
  trend,
  trendValue,
  color = "primary",
}) {
  useLanguage();
  const colorMap = {
    primary: "var(--primary)",
    success: "var(--success)",
    warning: "var(--warning)",
    danger: "var(--danger)",
  };

  const bgColor = colorMap[color] || colorMap.primary;

  return (
    <div className="flex items-start gap-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 transition-shadow hover:shadow-md active:scale-[0.99]">
      <div
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl sm:h-12 sm:w-12"
        style={{ backgroundColor: `${bgColor}15` }}
      >
        {typeof icon === "string" ? (
          <span className="text-3xl leading-none sm:text-2xl" style={{ color: bgColor }}>
            {icon}
          </span>
        ) : (
          <span style={{ color: bgColor }}>{icon}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm text-[var(--muted)]">{translate(label)}</p>
        {value !== null && value !== undefined && (
          <p className="mt-0.5 break-words text-3xl font-bold leading-tight text-[var(--text)] sm:text-2xl">
            {value}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {trend && (
            <span
              className={`inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded ${
                trend === "up"
                  ? "bg-[var(--success)]/10 text-[var(--success)]"
                  : trend === "down"
                    ? "bg-[var(--danger)]/10 text-[var(--danger)]"
                    : "bg-[var(--muted)]/10 text-[var(--muted)]"
              }`}
            >
              {trend === "up" ? "↑" : trend === "down" ? "↓" : "→"} {trendValue}
            </span>
          )}
          {sub && (
            <span className="break-words text-xs leading-5 text-[var(--muted)] whitespace-pre-line">
              {sub}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function KPICards({
  projects,
  financial,
  workforce,
  contracts,
  expenseMonth,
}) {
  const { t } = useLanguage();
  const cards = [
    {
      icon: "🏗️",
      label: t("kpi.totalProjects"),
      value: projects?.total_projects || 0,
      sub: `${projects?.status_breakdown?.ongoing || 0} ${t("kpi.ongoing")} · ${
        projects?.status_breakdown?.completed || 0
      } ${t("kpi.completed")}`,
      color: "primary",
    },
    {
      icon: "💰",
      label: t("kpi.totalOutflow"),
      value: null,
      sub: currencyBreakdown(
        financial?.grand_total_outflow?.usd,
        financial?.grand_total_outflow?.afn,
      ),
      color: "warning",
    },
    {
      icon: "📋",
      label: t("kpi.activeContracts"),
      value: contracts?.status_breakdown?.active || 0,
      sub: `USD: $${formatCurrency(
        financial?.contracts?.total_contract_value_usd,
      )}
AFN: ${formatCurrency(financial?.contracts?.total_contract_value_afn)}`,
      color: "primary",
    },
    {
      icon: "👷",
      label: t("kpi.activeEmployees"),
      value: workforce?.active_employees || 0,
      color: "success",
    },
    {
      icon: <Building2 className="h-6 w-6" />,
      label: t("kpi.officeExpensesThisMonth"),
      value: null,
      sub: currencyBreakdown(
        expenseMonth?.current_month?.office?.total_usd,
        expenseMonth?.current_month?.office?.total_afn,
      ),
      color: "warning",
    },
    {
      icon: <ReceiptText className="h-6 w-6" />,
      label: t("kpi.projectExpensesThisMonth"),
      value: null,
      sub: currencyBreakdown(
        expenseMonth?.current_month?.project?.total_usd,
        expenseMonth?.current_month?.project?.total_afn,
      ),
      color: "primary",
    },
    {
      icon: <WalletCards className="h-6 w-6" />,
      label: t("kpi.totalExpenses"),
      value: null,
      sub: currencyBreakdown(
        financial?.expenses?.total_usd,
        financial?.expenses?.total_afn,
      ),
      color: "success",
    },
    {
      icon: "📊",
      label: t("kpi.thisMonthExpenses"),
      value: null,
      trend: expenseMonth?.trend,
      trendValue: `${Math.abs(expenseMonth?.change_percentage || 0)}%`,
      sub: currencyBreakdown(
        expenseMonth?.current_month?.total_usd,
        expenseMonth?.current_month?.total_afn,
      ),
      color:
        expenseMonth?.trend === "up"
          ? "danger"
          : expenseMonth?.trend === "down"
            ? "success"
            : "primary",
    },
    {
      icon: "🚨",
      label: t("kpi.overdueProjects"),
      value: projects?.overdue_projects_count || 0,
      sub:
        projects?.overdue_projects_count > 0
          ? t("kpi.needAttention")
          : t("kpi.allOnTrack"),
      color: projects?.overdue_projects_count > 0 ? "danger" : "success",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {cards.map((card, i) => (
        <KPICard key={i} {...card} />
      ))}
    </div>
  );
}
