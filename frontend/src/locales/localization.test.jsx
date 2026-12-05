import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useMemo } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLanguage, setLanguage, t, translate } from "../i18n";
import { useLanguage } from "../hooks/useLanguage";
import en from "./en.json";
import dr from "./dr.json";
import ps from "./ps.json";
import messages from "./interface.json";
import ApartmentManagement from "../manager/Projects/ApartmentManagement";
import ServiceExpensesPage from "../manager/Services/ServiceExpensesPage";
import ServiceExpenseForm from "../manager/Services/ServiceExpenseForm";
import { ServiceFinancialSummary } from "../manager/Services/ServiceExpenseReports";
import CalendarMonthPicker from "../components/common/CalendarMonthPicker";
import PrintableReceiptModal from "../components/common/PrintableReceiptModal";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock("../api/axiosInstance", () => ({ default: api }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => ({ permissions: ["*"] }) }));
vi.mock("../hooks/useCalendar", () => ({ useCalendar: () => ({ calendar: "gregorian" }) }));
vi.mock("../context/CompanyContext", () => ({ useCompany: () => ({ company: { company_name: "Test Company" } }) }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  setLanguage("en");
  vi.clearAllMocks();
  api.post.mockResolvedValue({ data: { id: 42 } });
  api.patch.mockResolvedValue({ data: { id: 42 } });
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("options/") ? options : url.endsWith("summary/") ? { totals: {} } : [] }));
});
afterEach(() => {
  cleanup();
  setLanguage("en");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function MemoizedNavigation() {
  const { t } = useLanguage();
  const label = useMemo(() => t("managerNavbar.services"), [t]);
  return <span>{label}</span>;
}

const options = {
  projects: [], apartments: [],
  currencies: [{ value: "AFN", label: "Afghani" }, { value: "USD", label: "US Dollar" }],
  allocation_scopes: [{ value: "COMPANY", label: "Company-wide / unallocated" }],
  payment_methods: [{ value: "CASH", label: "Cash" }],
};

describe("application localization", () => {
  it("covers every English key and preserves interpolation parameters in both locales", () => {
    const check = (english, localized) => {
      for (const [key, value] of Object.entries(english)) {
        if (typeof value === "object") check(value, localized[key]);
        else {
          expect(localized[key], key).toBeTypeOf("string");
          expect(localized[key].trim(), key).not.toBe("");
          expect(localized[key].match(/\{\{[^{}]+\}\}/g) || [], key).toEqual(value.match(/\{\{[^{}]+\}\}/g) || []);
        }
      }
    };
    check(en, dr);
    check(en, ps);
    for (const [message, translations] of Object.entries(messages)) {
      for (const locale of ["dr", "ps"]) {
        expect(translations[locale], message).toMatch(/[\u0600-\u06ff]/);
        expect(translations[locale], message).not.toMatch(/\?{2,}/);
        const parameters = (value) => (value.match(/\{\{[^{}]+\}\}/g) || []).sort();
        expect(parameters(translations[locale]), message).toEqual(parameters(message));
      }
    }
  });

  it("updates memoized navigation and document direction when the language changes", () => {
    render(<MemoizedNavigation />);
    expect(screen.getByText("Services")).toBeInTheDocument();
    act(() => setLanguage("dr"));
    expect(screen.getByText("خدمات")).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    act(() => setLanguage("ps"));
    expect(screen.getByText("خدمتونه")).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("lang", "ps");
    act(() => setLanguage("invalid"));
    expect(getLanguage()).toBe("ps");
    act(() => setLanguage("en"));
    expect(document.documentElement).toHaveAttribute("dir", "ltr");
  });

  it.each(["dr", "ps"])("keeps entered expense data and API codes intact when switching to %s", async (language) => {
    const onSaved = vi.fn();
    render(<ServiceExpenseForm expense={null} options={options} categories={[{ id: 1, name: "Electricity", is_active: true }]} canPay onClose={vi.fn()} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Expense title"), { target: { value: "Building A lighting" } });
    fireEvent.change(screen.getByLabelText("Expense category"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Total amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByLabelText("Record an initial payment"));
    fireEvent.change(screen.getByLabelText("Payment amount"), { target: { value: "25" } });
    act(() => setLanguage(language));
    expect(screen.getByDisplayValue("Building A lighting")).toBeInTheDocument();
    expect(screen.getByLabelText(translate("Currency"))).toHaveValue("AFN");
    expect(screen.getByLabelText(translate("Allocation scope"))).toHaveValue("COMPANY");
    expect(screen.getByLabelText(translate("Payment method"))).toHaveValue("CASH");
    expect(screen.getByRole("option", { name: translate("Electricity") })).toHaveValue("1");
    fireEvent.click(screen.getByRole("button", { name: translate("Create expense") }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("services/expenses/", expect.objectContaining({
      title: "Building A lighting", currency: "AFN", allocation_scope: "COMPANY", allocation_method: "EQUAL",
      initial_payment: expect.objectContaining({ payment_method: "CASH", currency: "AFN" }),
    }));
  });

  it.each(["dr", "ps"])("preserves an existing expense allocation snapshot while editing in %s", async (language) => {
    setLanguage(language);
    const onSaved = vi.fn();
    const expense = { id: 42, title: "Saved expense", category: 1, amount: "100", currency: "AFN",
      expense_date: "2026-10-01", calendar_type: "gregorian", notes: "", description: "", reference_number: "",
      allocation_scope: "ALL_PROJECTS", allocation_method: "EQUAL", fully_allocated: true,
      selected_projects: [1], allocation_breakdown: [{ project: 1, apartment: null, amount: "100" }] };
    const editOptions = { ...options, projects: [{ id: 1, name: "Tower A" }], allocation_scopes: [...options.allocation_scopes, { value: "CUSTOM", label: "Projects and apartments" }] };
    render(<ServiceExpenseForm expense={expense} options={editOptions} categories={[{ id: 1, name: "Electricity", is_active: true }]} canPay onClose={vi.fn()} onSaved={onSaved} />);
    expect(screen.getByLabelText(translate("Allocation scope"))).toHaveValue("CUSTOM");
    fireEvent.click(screen.getByRole("button", { name: translate("Save changes") }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const payload = api.patch.mock.calls[0][1];
    expect(payload).not.toHaveProperty("allocation_scope");
    expect(payload).not.toHaveProperty("allocations");
    expect(payload.currency).toBe("AFN");
  });

  it.each(["dr", "ps"])("preserves financial metrics while localizing the summary in %s", (language) => {
    setLanguage(language);
    const totals = { collected: 1234, expenses: 900, paid: 600, outstanding: 300, balance: 634, unallocated: 100 };
    render(<ServiceFinancialSummary report={{ totals: { AFN: totals } }} />);
    expect(screen.getByText(translate("Total service expenses"))).toBeInTheDocument();
    for (const value of Object.values(totals)) {
      expect(screen.getByText(Number(value).toLocaleString("en-US", { minimumFractionDigits: 2 }) + " AFN")).toBeInTheDocument();
    }
  });

  it.each(["dr", "ps"])("keeps apartment tab identifiers intact in %s", async (language) => {
    setLanguage(language);
    render(<ApartmentManagement project={{ id: 1, name: "Building A" }} defaultExpanded hideHeader />);
    const overview = await screen.findByRole("tab", { name: t("ApartmentManagement.overview") });
    expect(overview).toHaveAttribute("aria-selected", "true");
    const inventory = screen.getByRole("tab", { name: t("ApartmentManagement.inventory") });
    fireEvent.click(inventory);
    expect(inventory).toHaveAttribute("aria-selected", "true");
    expect(inventory).toHaveAttribute("aria-controls", "apartment-inventory-panel");
    expect(document.getElementById("apartment-inventory-panel")).toBeInTheDocument();
  });

  it.each(["dr", "ps"])("keeps service-expense date filter values intact in %s", async (language) => {
    setLanguage(language);
    render(<MemoryRouter><ServiceExpensesPage /></MemoryRouter>);
    const range = await screen.findByLabelText(translate("Date range"));
    fireEvent.change(range, { target: { value: "today" } });
    expect(range).toHaveValue("today");
    fireEvent.click(screen.getByRole("button", { name: translate("Apply filters") }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("services/expenses/", expect.objectContaining({ params: expect.objectContaining({ period: "today" }) })));
    fireEvent.change(range, { target: { value: "custom" } });
    expect(screen.getByText(translate("From date"))).toBeInTheDocument();
    expect(screen.getByText(translate("To date"))).toBeInTheDocument();
  });

  it("localizes Afghan month names without changing the selected month", () => {
    render(<CalendarMonthPicker calendar="shamsi" value="1405-01" onChange={vi.fn()} />);
    act(() => setLanguage("ps"));
    expect(screen.getByRole("option", { name: "وری" })).toHaveValue("1");
    expect(screen.getAllByRole("combobox")[1]).toHaveValue("1");
  });

  it("prints a localized receipt with the active document language and direction", () => {
    vi.useFakeTimers();
    setLanguage("dr");
    const write = vi.fn();
    const printWindow = { document: { write, close: vi.fn() }, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow);
    render(<PrintableReceiptModal isOpen onClose={vi.fn()} title={translate("Service Payment Receipt")} receiptNumber="SVC-42" amount="100" currency="AFN" />);
    fireEvent.click(screen.getByRole("button", { name: translate("Print") }));
    const html = write.mock.calls[0][0];
    expect(html).toContain('lang="dr" dir="rtl"');
    expect(html).toContain(translate("Receipt No."));
    expect(html).toContain(translate("Currency"));
    expect(html).not.toContain("Currency:");
    vi.runAllTimers();
    expect(printWindow.print).toHaveBeenCalledOnce();
  });

  it("interpolates source messages without reprocessing user-provided placeholders", () => {
    setLanguage("ps");
    expect(translate("Fee for {{apartment}}", { apartment: "A-12" })).toContain("A-12");
    expect(t("ApartmentManagement.confirmDelete")).not.toContain("ApartmentManagement.");
    expect(translate("Notes: {{notes}}", { notes: "{{amount}}" })).toContain("{{amount}}");
  });
});
