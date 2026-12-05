import { translate } from "../i18n";
import {
  ClipboardPenLine,
  Receipt,
  CalendarCheck,
  FolderKanban,
  FileText,
  Users,
  Wallet,
  BarChart3,
  ClipboardList,
  HardHat,
  Building2,
  CreditCard,
  WalletCards,
} from "lucide-react";

import { useAuth } from "../auth/AuthContext";
import { APARTMENT_MANAGEMENT_PERMISSIONS, SERVICE_EXPENSE_PERMISSIONS } from "../auth/roles";
import NotificationBell from "../components/notifications/NotificationBell";
import { useLanguage } from "../hooks/useLanguage";
import { hasAnyPermission } from "../../utils/permissions";
import ResponsiveAppShell from "../components/navigation/ResponsiveAppShell";
import { useCompany } from "../context/CompanyContext";

export default function DataEntryRootLayout() {
  const { logout, user } = useAuth();
  const { t } = useLanguage();
  const { company } = useCompany();

  const permissions = user?.permissions || [];

  const links = [
    {
      label: t("dataEntry.nav.dashboard"),
      to: "/data-entry/dashboard",
      icon: ClipboardPenLine,
      visible: true,
    },

    {
      label: t("dataEntry.nav.projects") || translate("Projects"),
      to: "/data-entry/projects",
      icon: FolderKanban,
      visible: hasAnyPermission(permissions, [
        "projects.view",
        "projects.create",
        "projects.update",
        "projects.delete",
      ]),
    },

    {
      label: t("dataEntry.nav.apartmentManagement") || translate("Apartment Management"),
      to: "/data-entry/apartment-management",
      icon: Building2,
      visible: hasAnyPermission(permissions, APARTMENT_MANAGEMENT_PERMISSIONS),
    },

    {
      label: t("dataEntry.nav.apartmentSales") || translate("Apartment Sales"),
      to: "/data-entry/apartment-sales",
      icon: Building2,
      visible: hasAnyPermission(permissions, ["apartment_sales.view"]),
    },

    {
      label: t("dataEntry.nav.outstandingPayments") || translate("Outstanding Payments"),
      to: "/data-entry/outstanding-apartment-payments",
      icon: CreditCard,
      visible: hasAnyPermission(permissions, ["apartment_sales.view"]),
    },

    {
      label: t("dataEntry.nav.services") || translate("Services"),
      to: "/data-entry/services",
      icon: WalletCards,
      visible: hasAnyPermission(permissions, [
        "services.view",
        "service_payments.record",
        "service_payments.view",
      ]),
    },

    {
      label: translate("Service Expenses"),
      to: "/data-entry/service-expenses",
      icon: Receipt,
      visible: hasAnyPermission(permissions, SERVICE_EXPENSE_PERMISSIONS),
    },
    {
      label: t("dataEntry.nav.expenses"),
      to: "/data-entry/expenses",
      icon: Receipt,
      visible: hasAnyPermission(permissions, [
        "expenses.view",
        "expenses.create",
        "expenses.update",
        "expenses.delete",
      ]),
    },

    {
      label: t("dataEntry.nav.attendance"),
      to: "/data-entry/attendance",
      icon: CalendarCheck,
      visible: hasAnyPermission(permissions, [
        "attendance.view",
        "attendance.create",
        "attendance.update",
        "attendance.delete",
      ]),
    },

    {
      label: t("dataEntry.nav.contracts") || translate("Contracts"),
      to: "/data-entry/contracts",
      icon: FileText,
      visible: hasAnyPermission(permissions, [
        "contracts.view",
        "contracts.create",
        "contracts.update",
        "contracts.delete",
      ]),
    },

    {
      label: t("dataEntry.nav.subcontractors") || translate("Subcontractors"),
      to: "/data-entry/subcontractors",
      icon: ClipboardList,
      visible: hasAnyPermission(permissions, [
        "subcontractors.view",
        "subcontractors.create",
        "subcontractors.update",
        "subcontractors.delete",
      ]),
    },

    {
      label: t("dataEntry.nav.employees") || translate("Employees"),
      to: "/data-entry/employees",
      icon: Users,
      visible: hasAnyPermission(permissions, [
        "employees.view",
        "employees.create",
        "employees.update",
        "employees.delete",
      ]),
    },

    {
      label: t("dailyWorkers.title", "Daily Workers"),
      to: "/data-entry/daily-workers",
      icon: HardHat,
      visible: hasAnyPermission(permissions, [
        "daily_workers.view",
        "daily_workers.create",
        "daily_workers.update",
        "daily_workers.delete",
        "daily_worker_attendance.view",
        "daily_worker_attendance.create",
        "daily_worker_attendance.update",
        "daily_worker_payroll.view",
        "daily_worker_payroll.create",
        "daily_worker_payroll.update",
        "worker_advances.view",
      ]),
    },

    {
      label: t("dataEntry.nav.payrolls") || translate("Payrolls"),
      to: "/data-entry/payrolls",
      icon: Wallet,
      visible: hasAnyPermission(permissions, [
        "payrolls.view",
        "payrolls.create",
        "payrolls.update",
        "payrolls.delete",
      ]),
    },

    {
      label: t("dataEntry.nav.reports") || translate("Reports"),
      to: "/data-entry/reports",
      icon: BarChart3,
      visible: hasAnyPermission(permissions, [
        "reports.view",
        "reports.export",
        "apartment_sales_reports.view",
        "apartment_payment_reports.view",
        "apartment_outstanding_reports.view",
      ]),
    },
  ].filter((link) => link.visible);

  return (
    <ResponsiveAppShell
      title={t("dataEntry.title")}
      brandIcon={ClipboardPenLine}
      brandName={company.company_name}
      brandLogo={company.company_logo_url}
      brandSubtitle={t("dataEntry.title")}
      links={links}
      user={user}
      logout={logout}
      logoutLabel={t("auth.logout")}
      tools={
        <NotificationBell />
      }
    />
  );
}
