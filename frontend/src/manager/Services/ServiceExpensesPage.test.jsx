import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allocationError, allocationPreview, allocationTargets, toMinor } from "./expenseAllocation";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
const auth = vi.hoisted(() => ({ permissions: ["*"] }));
vi.mock("../../api/axiosInstance", () => ({ default: api }));
vi.mock("../../auth/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../hooks/useCalendar", () => ({ useCalendar: () => ({ calendar: "gregorian" }) }));
vi.mock("../../components/common/CalendarDatePicker", () => ({
  default: ({ label, value, onChange, required }) => <label>{label}<input type="date" required={required} value={value || ""} onChange={(e) => onChange(e.target.value)} /></label>,
}));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
import ServiceExpenseForm from "./ServiceExpenseForm";
import ServiceExpensesPage from "./ServiceExpensesPage";

const options = {
  projects: [{ id: 1, name: "Tower A" }, { id: 2, name: "Tower B" }],
  apartments: [
    { id: 11, project: 1, project_name: "Tower A", building_name: "Block A", apartment_number: "101" },
    { id: 12, project: 1, project_name: "Tower A", building_name: "Block A", apartment_number: "102" },
    { id: 21, project: 2, project_name: "Tower B", building_name: "Block B", apartment_number: "201" },
  ],
  currencies: [{ value: "AFN", label: "Afghani" }, { value: "USD", label: "US Dollar" }],
  payment_methods: [{ value: "CASH", label: "Cash" }, { value: "BANK_TRANSFER", label: "Bank transfer" }],
  allocation_scopes: [
    ["COMPANY", "Company-wide"], ["PROJECTS", "Selected projects"], ["ALL_PROJECTS", "All projects"],
    ["APARTMENTS", "Selected apartments"], ["ALL_APARTMENTS", "All apartments"],
    ["PROJECT_APARTMENTS", "Apartments in selected projects"], ["CUSTOM", "Projects and apartments"],
  ].map(([value, label]) => ({ value, label })),
};
const categories = [{ id: 1, name: "Electricity", is_active: true }];
const baseDraft = { amount: "100.00", currency: "AFN", allocation_scope: "COMPANY", allocation_method: "EQUAL", project_ids: [], allocations: [], fully_allocated: false };
const expense = {
  id: 1, title: "Common lighting", category: 1, category_name: "Electricity", amount: "100.00", currency: "AFN",
  expense_date: "2026-10-01", calendar_type: "gregorian", description: "", reference_number: "", notes: "",
  allocation_scope: "COMPANY", allocation_method: "EQUAL", fully_allocated: false, selected_projects: [],
  allocation_breakdown: [], total_paid: "20.00", remaining_amount: "80.00", unallocated_amount: "100.00", allocated_amount: "0.00",
  payment_status: "PARTIAL", created_by_name: "Admin", created_at: "2026-10-01 09:00", updated_at: "2026-10-01 09:00",
  payments: [{ id: 8, receipt_number: "SEXP-001", amount: "20.00", currency: "AFN", payment_date: "2026-10-02", payment_method: "CASH", recorded_by_name: "Admin", reversed_at: null }],
  attachments: [],
};
const report = { totals: { AFN: { collected: "150.00", expenses: "100.00", paid: "60.00", outstanding: "40.00", balance: "90.00", unallocated: "0.00" } }, by_category: [], by_project: [], by_apartment: [] };

beforeEach(() => {
  vi.clearAllMocks(); auth.permissions = ["*"];
  api.get.mockImplementation((url) => {
    if (url.endsWith("options/")) return Promise.resolve({ data: options });
    if (url === "services/expense-categories/") return Promise.resolve({ data: categories });
    if (url.endsWith("summary/")) return Promise.resolve({ data: report });
    if (url.endsWith("history/")) return Promise.resolve({ data: [{ id: 1, action: "service_expense.create", user: "Admin", timestamp: "2026-10-01 09:00", old_data: {}, new_data: {} }] });
    if (url === "services/expenses/1/") return Promise.resolve({ data: expense });
    if (url === "services/expenses/") return Promise.resolve({ data: { results: [expense], count: 1 } });
    return Promise.reject(new Error(`Unexpected request: ${url}`));
  });
  api.post.mockResolvedValue({ data: expense });
  api.patch.mockResolvedValue({ data: expense });
});

describe("allocation business scenarios", () => {
  it.each([
    ["ALL_PROJECTS", 2], ["ALL_APARTMENTS", 3],
    ["PROJECTS", 1], ["PROJECT_APARTMENTS", 2],
    ["COMPANY", 0],
  ])("resolves %s without duplicating targets", (allocation_scope, expected) => {
    expect(allocationTargets({ ...baseDraft, allocation_scope, project_ids: allocation_scope.startsWith("ALL") || allocation_scope === "COMPANY" ? [] : [1] }, options)).toHaveLength(expected);
  });
  it("allocates exact cents equally across apartments from multiple projects", () => {
    const rows = allocationPreview({ ...baseDraft, amount: "0.10", allocation_scope: "ALL_APARTMENTS" }, options);
    expect(rows.map((r) => r.amount)).toEqual(["0.04", "0.03", "0.03"]);
    expect(rows.reduce((sum, row) => sum + row.cents, 0)).toBe(10);
  });
  it("keeps project-level and apartment-level shares separate", () => {
    const draft = { ...baseDraft, allocation_scope: "CUSTOM", allocations: [{ project: 1 }, { apartment: 11 }, { apartment: 21 }] };
    expect(allocationPreview(draft, options).map((r) => r.amount)).toEqual(["33.34", "33.33", "33.33"]);
  });
  it("allows manual partial allocation and requires equality when marked full", () => {
    const draft = { ...baseDraft, allocation_scope: "CUSTOM", allocation_method: "MANUAL", allocations: [{ project: 1, amount: "30" }, { apartment: 21, amount: "20" }] };
    expect(allocationError(draft, options)).toBe("");
    expect(allocationError({ ...draft, fully_allocated: true }, options)).toMatch(/entire amount/);
  });
  it.each([
    [[{ project: 1, amount: "101" }], /exceed/],
    [[{ project: 1, amount: "-1" }], /non-negative/],
    [[{ project: 1, amount: "1.001" }], /non-negative/],
    [[{ project: 1, amount: "1" }, { project: 1, amount: "1" }], /Duplicate/],
  ])("rejects invalid manual allocation %#", (allocations, expected) => {
    expect(allocationError({ ...baseDraft, allocation_scope: "CUSTOM", allocation_method: "MANUAL", allocations }, options)).toMatch(expected);
  });
  it("rejects monetary precision loss", () => {
    expect(toMinor("9999999999999.99")).toBe(999999999999999);
    expect(toMinor("1.005")).toBeNaN();
    expect(toMinor("1e3")).toBeNaN();
  });
});

function renderForm(props = {}) {
  const saved = vi.fn();
  render(<ServiceExpenseForm options={options} categories={categories} canPay onClose={vi.fn()} onSaved={saved} {...props} />);
  return saved;
}
function fillBasic() {
  fireEvent.change(screen.getByLabelText("Expense title"), { target: { value: "Common lighting" } });
  fireEvent.change(screen.getByLabelText("Expense category"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Total amount"), { target: { value: "100.00" } });
}
function submitForm() { fireEvent.submit(screen.getByRole("button", { name: "Create expense" }).closest("form")); }

describe("expense form", () => {
  it("creates a company-wide unpaid expense with no payment side effects", async () => {
    const saved = renderForm(); fillBasic(); submitForm();
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("services/expenses/", expect.objectContaining({ allocation_scope: "COMPANY", allocations: [], amount: "100.00" }));
    expect(api.post.mock.calls[0][1]).not.toHaveProperty("initial_payment");
  });
  it("selects multiple projects and sends rounded equal shares", async () => {
    renderForm(); fillBasic();
    fireEvent.change(screen.getByLabelText("Allocation scope"), { target: { value: "PROJECTS" } });
    fireEvent.click(screen.getByRole("button", { name: "Select all projects" }));
    submitForm();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("services/expenses/", expect.objectContaining({
      project_ids: [1, 2], allocations: [{ project: 1, amount: "50.00" }, { project: 2, amount: "50.00" }],
    })));
  });
  it("filters apartments by project and selects apartment targets", async () => {
    renderForm(); fillBasic();
    fireEvent.change(screen.getByLabelText("Allocation scope"), { target: { value: "APARTMENTS" } });
    fireEvent.change(screen.getByLabelText("Filter apartments by project"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Select all apartments" }));
    submitForm();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("services/expenses/", expect.objectContaining({ allocations: [{ apartment: 21, amount: "100.00" }] })));
  });
  it("shows manual over-allocation errors without submitting", () => {
    renderForm(); fillBasic();
    fireEvent.change(screen.getByLabelText("Allocation scope"), { target: { value: "PROJECTS" } });
    fireEvent.click(screen.getByLabelText("Tower A"));
    fireEvent.change(screen.getByLabelText("Distribution method"), { target: { value: "MANUAL" } });
    fireEvent.change(screen.getByLabelText("Allocation for Project · Tower A"), { target: { value: "101" } });
    submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent("exceed");
    expect(api.post).not.toHaveBeenCalled();
  });
  it("submits an independent initial payment atomically with expense creation", async () => {
    renderForm(); fillBasic();
    fireEvent.click(screen.getByLabelText("Record an initial payment"));
    fireEvent.change(screen.getByLabelText("Payment amount"), { target: { value: "20" } });
    submitForm();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("services/expenses/", expect.objectContaining({ initial_payment: expect.objectContaining({ amount: "20", currency: "AFN", payment_method: "CASH", idempotency_key: expect.any(String) }) })));
  });
  it("preserves saved target snapshots on a metadata edit", async () => {
    renderForm({ expense: { ...expense, allocation_scope: "ALL_PROJECTS", unallocated_amount: "0.00",
      allocation_breakdown: [{ project: 1, apartment: null, amount: "100.00" }] } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Updated note" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }).closest("form"));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.patch.mock.calls[0][1]).not.toHaveProperty("allocation_scope");
    expect(api.patch.mock.calls[0][1]).not.toHaveProperty("allocations");
  });
});

function renderPage(path = "/manager/service-expenses") {
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/manager/service-expenses" element={<ServiceExpensesPage />} /><Route path="/manager/service-expenses/:id" element={<ServiceExpensesPage />} /></Routes></MemoryRouter>);
}

describe("service expense workspace", () => {
  it("shows list, financial balances and filters backed by the API", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: "Common lighting" })).toBeInTheDocument();
    expect(await screen.findByText("90.00 AFN")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search expenses"), { target: { value: "lighting" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("services/expenses/", { params: expect.objectContaining({ search: "lighting", page: 1 }) }));
    expect(api.get).toHaveBeenCalledWith("services/expenses/summary/", { params: { search: "lighting" } });
  });
  it("hides unauthorized write and report controls", async () => {
    auth.permissions = ["service_expenses.view"];
    renderPage();
    await screen.findByRole("link", { name: "Common lighting" });
    expect(screen.queryByRole("button", { name: "Add Expense" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Categories" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    expect(api.get.mock.calls.some(([url]) => url.endsWith("summary/"))).toBe(false);
  });
  it("records partial payments without modifying allocations", async () => {
    renderPage("/manager/service-expenses/1");
    fireEvent.click(await screen.findByRole("button", { name: "Record payment" }));
    fireEvent.change(screen.getByLabelText("Payment amount"), { target: { value: "30.00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save payment" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("services/expenses/1/payments/", expect.objectContaining({ amount: "30.00", currency: "AFN" })));
    expect(api.patch).not.toHaveBeenCalled();
  });
  it("requires a cancellation reason in the shared confirmation dialog", async () => {
    renderPage("/manager/service-expenses/1");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel expense" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel expense" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("reason");
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Duplicate entry" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel expense" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("services/expenses/1/cancel/", { reason: "Duplicate entry" }));
  });
  it("shows an empty state when no expenses match", async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("options/") ? options : url.includes("expense-categories") ? categories : url.endsWith("summary/") ? report : { results: [], count: 0 } }));
    renderPage();
    expect(await screen.findByText("No service expenses found")).toBeInTheDocument();
  });
});
