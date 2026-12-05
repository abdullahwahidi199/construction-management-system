import { translate } from "../../i18n";
import {
  BarChart3,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  ChevronDown,
  FileText,
  ReceiptText,
  Users,
} from "lucide-react";

import { REPORT_LIST } from "../../config/reportConfig";
import { useLanguage } from "../../hooks/useLanguage";
import { translateOrFallback } from "./reportUtils";

const ICONS = {
  projects: Building2,
  expenses: ReceiptText,
  payroll: BriefcaseBusiness,
  attendance: CalendarCheck,
  employees: Users,
  contracts: FileText,
  financial: BarChart3,
  apartment_sales: Building2,
  apartment_payments: ReceiptText,
  apartment_outstanding: BriefcaseBusiness,
};

export default function ReportSidebar({ activeKey, onSelect, reports = REPORT_LIST }) {
  const { t } = useLanguage();
  const activeReport = reports.find((report) => report.key === activeKey);
  const activeLabel = activeReport
    ? translateOrFallback(
        t,
        `reports.reportTypes.${activeReport.key}.label`,
        activeReport.label,
      )
    : translateOrFallback(t, "reports.title", "Reports");

  return (
    <section className="mb-5 rounded-md border border-[color:color-mix(in_srgb,var(--border)_72%,transparent)] bg-card p-2">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3 px-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[color:color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]">
            <BarChart3 size={19} strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              {translateOrFallback(t, "reports.center", "Report Center")}
            </p>
            <p className="truncate text-sm font-medium text-text">
              {activeLabel}
            </p>
          </div>
        </div>

        <div className="relative lg:hidden">
          <select
            value={activeKey}
            onChange={(event) => onSelect(event.target.value)}
            className="h-11 w-full appearance-none rounded-md border border-[color:color-mix(in_srgb,var(--border)_72%,transparent)] bg-bg px-3 pr-10 text-sm font-medium text-text outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/15"
            aria-label={translateOrFallback(t, "reports.selectReport", "Select report")}
          >
            {reports.map((report) => (
              <option key={report.key} value={report.key}>
                {translateOrFallback(
                  t,
                  `reports.reportTypes.${report.key}.label`,
                  report.label,
                )}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            strokeWidth={2}
          />
        </div>

        <nav
          className="hidden min-w-0 flex-wrap gap-1 rounded-md bg-bg p-1 lg:flex"
          aria-label={translate("Report navigation")}
        >
          {reports.map((report) => {
            const active = activeKey === report.key;
            const Icon = ICONS[report.key] || BarChart3;
            return (
              <button
                key={report.key}
                type="button"
                onClick={() => onSelect(report.key)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex h-9 items-center gap-2 rounded px-3 text-sm font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/35
                  ${
                    active
                      ? "bg-card text-[var(--primary)]"
                      : "text-muted hover:bg-hover hover:text-text"
                  }`}
              >
                <Icon size={16} strokeWidth={2} />
                <span className="truncate">
                  {translateOrFallback(
                    t,
                    `reports.reportTypes.${report.key}.label`,
                    report.label,
                  )}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </section>
  );
}
