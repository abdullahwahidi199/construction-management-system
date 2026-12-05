import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("../../api/axiosInstance", () => ({ default: api }));
vi.mock("../../auth/AuthContext", () => ({
  useAuth: () => ({
    permissions: [
      "services.view",
      "service_settings.manage",
      "service_charges.generate",
      "service_charges.adjust",
      "service_payments.record",
      "service_payments.view",
    ],
  }),
}));
vi.mock("../../hooks/useCalendar", () => ({
  useCalendar: () => ({ calendar: "gregorian" }),
}));
vi.mock("../../components/common/CalendarMonthPicker", () => ({
  default: ({ value, onChange }) => (
    <input aria-label="Service period" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock("../../components/common/CalendarDatePicker", () => ({
  default: ({ label = "Payment date", value, onChange }) => (
    <label>{label}<input aria-label={label} value={value || ""} onChange={(event) => onChange(event.target.value)} /></label>
  ),
}));
vi.mock("react-hot-toast", () => ({ default: toast }));

import ServicesPage from "./ServicesPage";

const apartment = {
  id: 11,
  project: 7,
  project_name: "River Tower",
  building: 3,
  building_name: "Block A",
  floor: 2,
  floor_number: 1,
  apartment_number: "A-01",
};
const charge = {
  id: 21,
  apartment: 11,
  apartment_number: "A-01",
  project: 7,
  project_name: "River Tower",
  building: 3,
  building_name: "Block A",
  period_start: "2026-10-01",
  period_end: "2026-10-31",
  amount: "2000.00",
  total_paid: "0.00",
  remaining_amount: "2000.00",
  currency: "AFN",
  payment_status: "UNPAID",
};

function mockRequests() {
  api.get.mockImplementation((url) => {
    if (url === "projects/") return Promise.resolve({ data: [{ id: 7, name: "River Tower" }] });
    if (url.includes("buildings")) return Promise.resolve({ data: [{ id: 3, project: 7, name: "Block A" }] });
    if (url.includes("apartments")) return Promise.resolve({ data: [apartment] });
    if (url === "services/settings/") return Promise.resolve({ data: [] });
    if (url.includes("charges/overview")) return Promise.resolve({ data: { currencies: {}, paid_count: 0, partial_count: 0, unpaid_count: 1 } });
    if (url === "services/charges/") return Promise.resolve({ data: [charge] });
    if (url === "services/payments/") return Promise.resolve({ data: [] });
    return Promise.resolve({ data: [] });
  });
}

const browserCrypto = globalThis.crypto;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cryptoEnvironments = [
  ["native UUID support", () => browserCrypto],
  ["HTTP/LAN without randomUUID", () => ({
    getRandomValues: (bytes) => browserCrypto.getRandomValues(bytes),
  })],
  ["no browser crypto API", () => undefined],
];

describe("ServicesPage payments and drafts", () => {
  beforeEach(() => {
    sessionStorage.clear();
    api.get.mockReset();
    api.post.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
    mockRequests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(cryptoEnvironments)("records individual payments with %s", async (_label, createCrypto) => {
    vi.stubGlobal("crypto", createCrypto());
    api.post.mockResolvedValue({ data: {} });
    render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Monthly Charges" }));
    fireEvent.click(await screen.findByRole("button", { name: "Record payment" }));

    const submitPayment = async () => {
      const dialog = screen.getByRole("dialog", { name: "Record service payment" });
      fireEvent.change(within(dialog).getByRole("spinbutton", { name: "Payment amount" }), { target: { value: "500" } });
      fireEvent.change(within(dialog).getByLabelText("Payment date"), { target: { value: "2026-10-05" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Record payment" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    };

    await submitPayment();
    expect(api.post).toHaveBeenLastCalledWith("services/payments/", expect.objectContaining({
      charge: charge.id, amount: "500", currency: "AFN", payment_date: "2026-10-05",
      idempotency_key: expect.stringMatching(uuidV4),
    }));
    const firstKey = api.post.mock.calls[0][1].idempotency_key;
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));
    await submitPayment();
    expect(api.post.mock.calls[1][1].idempotency_key).toMatch(uuidV4);
    expect(api.post.mock.calls[1][1].idempotency_key).not.toBe(firstKey);
  });

  it.each(cryptoEnvironments)("records bulk payments with %s", async (_label, createCrypto) => {
    vi.stubGlobal("crypto", createCrypto());
    api.post.mockResolvedValue({ data: { created: 1, failed: 0, results: [] } });
    render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Payments" }));
    fireEvent.change(await screen.findByRole("spinbutton", { name: "Payment for A-01" }), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("Common payment date"), { target: { value: "2026-10-05" } });
    const savedKey = JSON.parse(sessionStorage.getItem("cms.services.payments")).rows[charge.id].idempotency_key;
    expect(savedKey).toMatch(uuidV4);
    fireEvent.click(screen.getByRole("button", { name: "Save payments" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("services/payments/bulk/", {
      rows: [expect.objectContaining({
        charge: charge.id, amount: "500", payment_date: "2026-10-05", idempotency_key: savedKey,
      })],
    }));
    await waitFor(() => expect(sessionStorage.getItem("cms.services.payments")).toBeNull());
  });

  it.each([
    ["invalid legacy", "1794836021061-c69389fc1689a"],
    ["missing", undefined],
    ["valid", "6ad611f8-5633-4c7c-bf8d-cff4b403740b"],
  ])("restores %s payment keys and keeps retry keys stable", async (_label, originalKey) => {
    vi.stubGlobal("crypto", { getRandomValues: (bytes) => browserCrypto.getRandomValues(bytes) });
    sessionStorage.setItem("cms.services.payments", JSON.stringify({
      project: "7", building: "3", search: "A-01", service_period: "2026-10",
      selectedIds: [charge.id], common_date: "2026-10-05", common_method: "CASH",
      rows: { [charge.id]: {
        charge: charge.id, amount: "500", payment_date: "2026-10-05", payment_method: "CASH",
        reference_number: "REF-10", notes: "Saved payment", idempotency_key: originalKey,
      } },
    }));
    api.post.mockResolvedValueOnce({ data: {
      created: 0, failed: 1,
      results: [{ index: 0, success: false, errors: { amount: ["Check this amount."] } }],
    } }).mockResolvedValueOnce({ data: { created: 1, failed: 0, results: [] } });

    const first = render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Payments" }));
    expect(await screen.findByRole("spinbutton", { name: "Payment for A-01" })).toHaveValue(500);
    const savedKey = JSON.parse(sessionStorage.getItem("cms.services.payments")).rows[charge.id].idempotency_key;
    expect(savedKey).toMatch(uuidV4);
    if (originalKey?.match(uuidV4)) expect(savedKey).toBe(originalKey);
    else expect(savedKey).not.toBe(originalKey);
    first.unmount();

    render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Payments" }));
    await screen.findByRole("spinbutton", { name: "Payment for A-01" });
    fireEvent.click(screen.getByRole("button", { name: "Save payments" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("0 saved; 1 rows need correction."));
    expect(JSON.parse(sessionStorage.getItem("cms.services.payments")).rows[charge.id].idempotency_key).toBe(savedKey);
    fireEvent.click(screen.getByRole("button", { name: "Save payments" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("1 payments recorded."));
    expect(api.post).toHaveBeenCalledTimes(2);
    for (const [url, payload] of api.post.mock.calls) {
      expect(url).toBe("services/payments/bulk/");
      expect(payload.rows).toEqual([expect.objectContaining({
        charge: charge.id, amount: "500", payment_date: "2026-10-05", payment_method: "CASH",
        reference_number: "REF-10", notes: "Saved payment", idempotency_key: savedKey,
      })]);
    }
    await waitFor(() => expect(sessionStorage.getItem("cms.services.payments")).toBeNull());
  });

  it("restores an unfinished bulk service setup after navigation/remount", async () => {
    const first = render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Service Setup" }));
    const fee = await screen.findByRole("spinbutton", { name: "Fee for A-01" });
    fireEvent.change(fee, { target: { value: "1750" } });
    await waitFor(() => expect(sessionStorage.getItem("cms.services.setup")).toContain("1750"));
    first.unmount();

    render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Service Setup" }));
    expect(await screen.findByRole("spinbutton", { name: "Fee for A-01" })).toHaveValue(1750);
  });

  it("clears the setup draft only after a successful bulk save", async () => {
    api.post.mockResolvedValue({ data: { created: 1, updated: 0, settings: [] } });
    render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Service Setup" }));
    fireEvent.change(await screen.findByRole("spinbutton", { name: "Fee for A-01" }), { target: { value: "2000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save selected" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      "services/settings/bulk/",
      { rows: [expect.objectContaining({ apartment: 11, default_fee: "2000" })] },
    ));
    await waitFor(() => expect(sessionStorage.getItem("cms.services.setup")).toBeNull());
  });

  it("persists and explicitly discards an unfinished bulk payment", async () => {
    render(<ServicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Payments" }));
    const amount = await screen.findByRole("spinbutton", { name: "Payment for A-01" });
    fireEvent.change(amount, { target: { value: "500" } });
    await waitFor(() => expect(sessionStorage.getItem("cms.services.payments")).toContain("500"));
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(screen.getByRole("spinbutton", { name: "Payment for A-01" })).toHaveValue(null);
    expect(sessionStorage.getItem("cms.services.payments")).toBeNull();
  });
});

