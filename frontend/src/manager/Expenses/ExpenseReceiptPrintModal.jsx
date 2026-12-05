import { getLanguage, translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import { X, Printer } from "lucide-react";
import { useRef } from "react";
import { useCalendar } from "../../hooks/useCalendar";
import useBodyScrollLock from "../../hooks/useBodyScrollLock";
import { useCompany } from "../../context/CompanyContext";
import {
  PrintBrandFooter,
  PrintBrandHeader,
  renderPrintBrandFooter,
  renderPrintBrandHeader,
  renderPrintBrandingStyles,
} from "../../components/common/PrintBranding";

export default function ExpenseReceiptPrintModal({ isOpen, onClose, expense }) {
  useLanguage();
  const printRef = useRef();

  const { formatDate, formatDateTime } = useCalendar("expenses");
  const { company } = useCompany();

  useBodyScrollLock(isOpen);

  if (!isOpen || !expense) return null;

  const canPrint = expense.approval_status === "approved";

  const projectLabel =
    expense.expense_scope === "office" ? translate("Office") : expense.project_name || "—";

  const displayDate = (dateString, fallback) => {
    return formatDate(dateString) || fallback || "—";
  };

  const displayDateTime = (dateString, fallback) => {
    return formatDateTime(dateString) || fallback || "—";
  };

  const preparedBy = expense.created_by_name || "-";
  const approvedBy = expense.approved_by_name || "-";

  const approvalDate = displayDateTime(expense.approved_at);

  const expenseDate = displayDate(
    expense.expense_date,
    expense.formatted_expense_date,
  );

  const totalUsd = expense.total_usd_equivalent ?? expense.total_usd ?? 0;

  const totalAfn = expense.total_afn_equivalent ?? expense.total_afn ?? 0;

  const contractSummary = expense.contract_financial_summary;

  const formatMoney = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const contractHistoryRows = contractSummary
    ? [
        {
          currency: "USD",
          symbol: "$",
          payments: Number(contractSummary.payments_made_usd || 0),
          expenses: Number(contractSummary.total_contract_expenses_usd || 0),
          total: Number(contractSummary.total_cash_outflow_usd || 0),
        },
        {
          currency: "AFN",
          symbol: "AFN ",
          payments: Number(contractSummary.payments_made_afn || 0),
          expenses: Number(contractSummary.total_contract_expenses_afn || 0),
          total: Number(contractSummary.total_cash_outflow_afn || 0),
        },
      ].filter((row) => row.payments || row.expenses || row.total)
    : [];

  const contractHistoryHtml = contractSummary
    ? `
      <div class="section">
        <div class="section-title">
          ${translate("Contract Payment History")}
        </div>

        <div class="contract-name">
          ${expense.contract_label || translate("Contract")}
        </div>

        <div class="amounts contract-amounts">

          ${contractHistoryRows
            .map(
              (row) => `
                <div class="amount-row">
                  <span class="label">
                    ${translate("Recorded contract payments (")}${row.currency})
                  </span>

                  <span class="value">
                    ${row.symbol}${formatMoney(row.payments)}
                  </span>
                </div>

                <div class="amount-row">
                  <span class="label">
                    ${translate("Linked approved expenses (")}${row.currency})
                  </span>

                  <span class="value">
                    ${row.symbol}${formatMoney(row.expenses)}
                  </span>
                </div>

                <div class="amount-row total">
                  <span class="label">
                    ${translate("Total paid to contract (")}${row.currency})
                  </span>

                  <span class="value">
                    ${row.symbol}${formatMoney(row.total)}
                  </span>
                </div>
              `,
            )
            .join("")}

        </div>
      </div>
    `
    : "";

  const handlePrint = () => {
    if (!canPrint) return;

    const printWindow = window.open("", "_blank", "width=1000,height=750");

    if (!printWindow) return;

    printWindow.document.write(`
      <!DOCTYPE html>

      <html lang="${getLanguage()}" dir="${getLanguage() === "en" ? "ltr" : "rtl"}">
        <head>

          <meta charset="UTF-8" />

          <title>
            Expense Receipt #${expense.serial_number || ""}
          </title>

          <style>

            /*
            ==================================================
            PAGE SETTINGS

            IMPORTANT:
            Browser page margins are intentionally ZERO.

            The actual safe margin is created using
            .print-sheet padding below.

            This means Chrome/Edge can stay on:
            Margins -> None

            and the document STILL has its own margin.
            ==================================================
            */

            @page {
              size: A4 portrait;
              margin: 0;
            }

            * {
              margin: 0;
              padding: 0;
              box-sizing: border-box;
            }

            html,
            body {
              width: 100%;
              margin: 0;
              padding: 0;
              background: white;
            }

            body {
  font-family:
    -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    Roboto,
    "Helvetica Neue",
    Arial,
    sans-serif;

  color: #111827;
  font-size: 13px;
  line-height: 1.4;
}


            /*
            ==================================================
            REAL PRINT MARGIN

            THIS IS THE IMPORTANT PART.

            10mm around the actual document.

            A4:
            Width  = 210mm
            Height = 297mm

            Content width:
            210 - 10 - 10 = 190mm

            So the receipt still uses about 90% of the page.
            ==================================================
            */

            .print-sheet {
              width: 100%;
              min-height: 100vh;

              padding:
                10mm
                10mm
                10mm
                10mm;

              background: #ffffff;
            }


            .document {
              width: 100%;
              max-width: 100%;
              margin: 0;
              padding: 0;
            }


            /*
            ==================================================
            SHARED COMPANY BRANDING
            ==================================================
            */

            ${renderPrintBrandingStyles()}


            .company-brand-header {
              width: 100%;

              gap: 12px;

              padding-bottom: 9px;

              margin-bottom: 12px;
            }


            .company-brand-logo {
              width: 44px;
              height: 44px;
            }


            .company-brand-name {
              font-size: 18px;
              font-weight: 800;
            }


            .company-brand-detail {
              font-size: 11px;
              margin-top: 2px;
            }


            .company-document-meta {
              min-width: 140px;
            }


            .company-document-title {
              font-size: 17px;
              font-weight: 800;
            }


            .company-document-subtitle {
              font-size: 11px;
              margin-top: 2px;
            }


            .receipt-title {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.7px;
  color: #6b7280;
}

.serial {
  margin-top: 2px;
  font-size: 19px;
  font-weight: 800;
  color: #111827;
}

.receipt-date {
  margin-top: 3px;
  font-size: 11px;
  color: #6b7280;
}



            /*
            ==================================================
            INFORMATION GRID
            ==================================================
            */

            .info-grid {
              display: grid;

              grid-template-columns:
                repeat(3, minmax(0, 1fr));

              gap: 1px;

              background: #d1d5db;

              border: 1px solid #d1d5db;

              border-radius: 6px;

              overflow: hidden;

              margin-bottom: 7px;
            }


            .info-grid .cell {
              min-width: 0;

              background: #fafafa;

              padding: 7px 9px;
            }


            .info-grid .label {
  margin-bottom: 3px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.45px;
  color: #6b7280;
}


            .info-grid .value {
  font-size: 13px;
  font-weight: 600;
  color: #111827;
  text-transform: capitalize;
  overflow-wrap: anywhere;
}



            /*
            ==================================================
            SECTIONS
            ==================================================
            */

            .section {
              margin-top: 11px;
              margin-bottom: 11px;
            }


            .section-title {
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid #d1d5db;

  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.75px;
  color: #374151;
}

/* Description */
.description-box {
  padding: 3px 1px;
  font-size: 13px;
  line-height: 1.45;
  color: #1f2937;
  overflow-wrap: anywhere;
}

/* Contract name */
.contract-name {
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 700;
  color: #111827;
}


            /*
            ==================================================
            MONEY TABLE
            ==================================================
            */

            .amounts {
              width: 100%;

              border:
                1px solid #d1d5db;

              border-radius: 6px;

              overflow: hidden;

              background: #ffffff;
            }


            .contract-amounts {
              margin-top: 4px;
            }


            .amount-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;

  min-height: 34px;
  padding: 7px 10px;

  border-bottom: 1px solid #e5e7eb;

  font-size: 12px;
}


            .amount-row:last-child {
              border-bottom: none;
            }


            .amount-row .label {
  color: #4b5563;
  font-size: 12px;
}

.amount-row .value {
  flex-shrink: 0;
  font-size: 12.5px;
  font-weight: 700;
  color: #111827;
  text-align: right;
}

.amount-row.total .label {
  font-size: 12px;
  font-weight: 700;
  color: #e5e7eb;
}

.amount-row.total .value {
  font-size: 14px;
  font-weight: 800;
  color: #ffffff;
}


            .amount-row.total {
              background: #111827;
            }


            .amount-row.total .label {
              font-weight: 700;

              color: #e5e7eb;
            }


            .amount-row.total .value {
              font-size: 11px;

              font-weight: 800;

              color: #ffffff;
            }


            /*
            ==================================================
            SIGNATURE SECTION
            ==================================================
            */

            .signatures {
              display: grid;

              grid-template-columns:
                repeat(4, minmax(0, 1fr));

              gap: 15px;

              margin-top: 25px;
            }


            .signature-block {
              min-width: 0;

              text-align: center;
            }


            .signature-line {
              height: 32px;

              margin-bottom: 5px;

              border-bottom:
                1px solid #9ca3af;
            }


            .signature-block .role {
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: #111827;
}


            .signature-block .hint {
              margin-top: 3px;

              font-size: 9.5px;

              color: #6b7280;

              overflow-wrap: anywhere;
            }


            /*
            ==================================================
            FOOTER
            ==================================================
            */

            .company-brand-footer {
  margin-top: 16px;
  padding-top: 7px;
  font-size: 10px;
  line-height: 1.35;
}


            /*
            ==================================================
            PRINT
            ==================================================
            */

            @media print {

              html,
              body {
                width: 100%;

                margin: 0 !important;

                padding: 0 !important;
              }


              /*
              DO NOT REMOVE THIS.

              This is what physically keeps
              the receipt away from page edges.
              */
              .print-sheet {
                width: 100%;

                padding:
                  10mm
                  10mm
                  10mm
                  10mm !important;
              }


              .document {
                width: 100%;

                max-width: none;

                margin: 0;

                padding: 0;
              }


              .section,
              .info-grid,
              .amounts,
              .signatures,
              .company-brand-header,
              .company-brand-footer {
                break-inside: avoid;

                page-break-inside: avoid;
              }


              .amount-row.total,
              .amount-row.subtotal,
              .info-grid .cell {
                -webkit-print-color-adjust:
                  exact;

                print-color-adjust:
                  exact;
              }
            }

          </style>

        </head>


        <body>

          <!--
          =============================================
          PHYSICAL PAGE SAFE AREA
          =============================================
          -->

          <main class="print-sheet">

            <div class="document">


              <!-- COMPANY HEADER -->

              ${renderPrintBrandHeader(company, {
                title: translate("Expense Receipt"),
                subtitle: translate("Official Expense Record"),

                metaHtml: `
                  <div class="receipt-title">
                    ${translate("Receipt No.")}
                  </div>

                  <div class="serial">
                    #${expense.serial_number || "—"}
                  </div>

                  <div class="receipt-date">
                    ${expenseDate}
                  </div>
                `,
              })}


              <!-- ==================================
                   BASIC EXPENSE INFORMATION
              =================================== -->

              <div class="info-grid">

                <div class="cell">

                  <div class="label">
                    ${translate("Project")}
                  </div>

                  <div class="value">
                    ${projectLabel}
                  </div>

                </div>


                <div class="cell">

                  <div class="label">
                    ${translate("Type")}
                  </div>

                  <div class="value">
                    ${expense.expense_type || "—"}
                  </div>

                </div>


                <div class="cell">

                  <div class="label">
                    ${translate("Paid To")}
                  </div>

                  <div class="value">
                    ${expense.paid_to || "—"}
                  </div>

                </div>

              </div>


              <div class="info-grid">

                <div class="cell">

                  <div class="label">
                    ${translate("Prepared By")}
                  </div>

                  <div class="value">
                    ${preparedBy}
                  </div>

                </div>


                <div class="cell">

                  <div class="label">
                    ${translate("Approved By")}
                  </div>

                  <div class="value">
                    ${approvedBy}
                  </div>

                </div>


                <div class="cell">

                  <div class="label">
                    ${translate("Approval Date")}
                  </div>

                  <div class="value">
                    ${approvalDate}
                  </div>

                </div>

              </div>


              <!-- ==================================
                   DESCRIPTION
              =================================== -->

              <div class="section">

                <div class="section-title">
                  ${translate("Description")}
                </div>

                <div class="description-box">
                  ${expense.description || "—"}
                </div>

              </div>


              <!-- ==================================
                   AMOUNT BREAKDOWN
              =================================== -->

              <div class="section">

                <div class="section-title">
                  ${translate("Amount Breakdown")}
                </div>


                <div class="amounts">

                  <div class="amount-row">

                    <span class="label">
                      ${translate("USD Amount")}
                    </span>

                    <span class="value">
                      $${formatMoney(expense.amount_usd)}
                    </span>

                  </div>


                  <div class="amount-row">

                    <span class="label">
                      ${translate("AFN Amount")}
                    </span>

                    <span class="value">
                      AFN ${formatMoney(expense.amount_afn)}
                    </span>

                  </div>


                  <div class="amount-row">

                    <span class="label">
                      ${translate("Exchange Rate")}
                    </span>

                    <span class="value">
                      ${
                        expense.exchange_rate
                          ? formatMoney(expense.exchange_rate)
                          : "—"
                      }
                    </span>

                  </div>


                  <div class="amount-row subtotal">

                    <span class="label">
                      ${translate("Total AFN Equivalent")}
                    </span>

                    <span class="value">
                      AFN ${formatMoney(totalAfn)}
                    </span>

                  </div>


                  <div class="amount-row total">

                    <span class="label">
                      ${translate("Total USD Equivalent")}
                    </span>

                    <span class="value">
                      $${formatMoney(totalUsd)}
                    </span>

                  </div>

                </div>

              </div>


              <!-- ==================================
                   CONTRACT PAYMENT HISTORY
              =================================== -->

              ${contractHistoryHtml}


              <!-- ==================================
                   REMARKS
              =================================== -->

              ${
                expense.remarks
                  ? `
                    <div class="section">

                      <div class="section-title">
                        ${translate("Remarks")}
                      </div>

                      <div class="description-box">
                        ${expense.remarks}
                      </div>

                    </div>
                  `
                  : ""
              }


              <!-- ==================================
                   SIGNATURES
              =================================== -->

              <div class="signatures">


                <div class="signature-block">

                  <div class="signature-line"></div>

                  <div class="role">
                    ${translate("Prepared By")}
                  </div>

                  <div class="hint">
                    ${preparedBy}
                  </div>

                </div>


                <div class="signature-block">

                  <div class="signature-line"></div>

                  <div class="role">
                    ${translate("Checked By")}
                  </div>

                  <div class="hint">
                    Name & Signature
                  </div>

                </div>


                <div class="signature-block">

                  <div class="signature-line"></div>

                  <div class="role">
                    ${translate("Approved By")}
                  </div>

                  <div class="hint">
                    ${approvedBy}
                  </div>

                </div>


                <div class="signature-block">

                  <div class="signature-line"></div>

                  <div class="role">
                    ${translate("Received By")}
                  </div>

                  <div class="hint">
                    Name & Signature
                  </div>

                </div>

              </div>


              <!-- ==================================
                   FOOTER
              =================================== -->

              ${renderPrintBrandFooter(
                company,
                "This is a system-generated document.",
              )}


            </div>

          </main>

        </body>

      </html>
    `);

    printWindow.document.close();

    printWindow.focus();

    setTimeout(() => {
      printWindow.print();

      printWindow.close();
    }, 300);
  };

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-[60] bg-black/50" onClick={onClose} />

      {/* Modal */}
      <div className="mobile-modal-surface fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 md:p-6">
        <div
          className="
            mobile-modal-panel
            flex
            max-h-[calc(100vh-24px)]
            w-full
            max-w-3xl
            flex-col
            overflow-hidden
            rounded-2xl
            border
            border-[var(--border)]
            bg-[var(--card)]
            shadow-2xl
            sm:max-h-[calc(100vh-40px)]
            md:max-h-[calc(100vh-48px)]
          "
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div
            className="
            mobile-modal-header
            flex
            shrink-0
            flex-col
            gap-3
            border-b
            border-[var(--border)]
            px-6
            py-4
            sm:flex-row
            sm:items-center
            sm:justify-between
          "
          >
            <h2 className="text-lg font-semibold text-[var(--text)]">{translate("Expense Receipt Preview")}</h2>

            <div className="flex w-full items-center gap-2 sm:w-auto">
              <button
                onClick={handlePrint}
                disabled={!canPrint}
                className="
                  inline-flex
                  min-h-12
                  flex-1
                  items-center
                  justify-center
                  gap-2
                  rounded-lg
                  bg-[var(--primary)]
                  px-4
                  py-2
                  text-sm
                  font-medium
                  text-white
                  transition-opacity
                  hover:opacity-90
                  disabled:opacity-50
                  sm:flex-none
                "
              >
                <Printer className="h-4 w-4" />{translate("Print")}</button>

              <button
                onClick={onClose}
                aria-label={translate("Close")}
                className="
                  inline-flex
                  h-12
                  w-12
                  items-center
                  justify-center
                  rounded-lg
                  text-[var(--muted)]
                  transition-colors
                  hover:bg-[var(--hover)]
                  hover:text-[var(--text)]
                "
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Scrollable preview */}
          <div
            className="
            mobile-scrollbar
            flex-1
            overflow-auto
            bg-[var(--bg)]
          "
          >
            {!canPrint && (
              <div
                className="
                border-b
                border-amber-500/20
                bg-amber-500/10
                px-6
                py-3
                text-sm
                text-amber-700
                dark:text-amber-300
              "
              >{translate("Expense must be approved before printing.")}</div>
            )}

            <div
              ref={printRef}
              className="
                mx-auto
                max-w-3xl
                p-4
                sm:p-8
                md:p-10
              "
            >
              {/* Branding */}
              <PrintBrandHeader
                title={translate("Expense Receipt")}
                subtitle={translate("Official Expense Record")}
                meta={
                  <div className="text-right">
                    <p
                      className="
                      text-[11px]
                      font-bold
                      uppercase
                      tracking-widest
                      text-slate-500
                    "
                    >{translate("Receipt No.")}</p>

                    <p
                      className="
                      mt-0.5
                      text-xl
                      font-extrabold
                      text-slate-900
                    "
                    >
                      #{expense.serial_number || "—"}
                    </p>

                    <p
                      className="
                      mt-0.5
                      text-xs
                      text-slate-500
                    "
                    >
                      {expenseDate}
                    </p>
                  </div>
                }
              />

              {/* First information row */}
              <div
                className="
                mb-3
                grid
                grid-cols-1
                gap-px
                overflow-hidden
                rounded-lg
                border
                border-[var(--border)]
                bg-[var(--border)]
                sm:grid-cols-3
              "
              >
                <div className="bg-[var(--card)] px-4 py-3">
                  <p
                    className="
                    mb-1
                    text-[10px]
                    font-semibold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Project")}</p>

                  <p
                    className="
                    text-sm
                    font-semibold
                    text-[var(--text)]
                  "
                  >
                    {projectLabel}
                  </p>
                </div>

                <div className="bg-[var(--card)] px-4 py-3">
                  <p
                    className="
                    mb-1
                    text-[10px]
                    font-semibold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Type")}</p>

                  <p
                    className="
                    text-sm
                    font-semibold
                    capitalize
                    text-[var(--text)]
                  "
                  >
                    {expense.expense_type || "—"}
                  </p>
                </div>

                <div className="bg-[var(--card)] px-4 py-3">
                  <p
                    className="
                    mb-1
                    text-[10px]
                    font-semibold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Paid To")}</p>

                  <p
                    className="
                    text-sm
                    font-semibold
                    text-[var(--text)]
                  "
                  >
                    {expense.paid_to || "—"}
                  </p>
                </div>
              </div>

              {/* Second information row */}
              <div
                className="
                mb-7
                grid
                grid-cols-1
                gap-px
                overflow-hidden
                rounded-lg
                border
                border-[var(--border)]
                bg-[var(--border)]
                sm:grid-cols-3
              "
              >
                <div className="bg-[var(--card)] px-4 py-3">
                  <p
                    className="
                    mb-1
                    text-[10px]
                    font-semibold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Prepared By")}</p>

                  <p
                    className="
                    text-sm
                    font-semibold
                    text-[var(--text)]
                  "
                  >
                    {preparedBy}
                  </p>
                </div>

                <div className="bg-[var(--card)] px-4 py-3">
                  <p
                    className="
                    mb-1
                    text-[10px]
                    font-semibold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Approved By")}</p>

                  <p
                    className="
                    text-sm
                    font-semibold
                    text-[var(--text)]
                  "
                  >
                    {approvedBy}
                  </p>
                </div>

                <div className="bg-[var(--card)] px-4 py-3">
                  <p
                    className="
                    mb-1
                    text-[10px]
                    font-semibold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Approval Date")}</p>

                  <p
                    className="
                    text-sm
                    font-semibold
                    text-[var(--text)]
                  "
                  >
                    {approvalDate}
                  </p>
                </div>
              </div>

              {/* Description */}
              <div className="mb-7">
                <p
                  className="
                  mb-2
                  border-b
                  border-[var(--border)]
                  pb-1.5
                  text-[11px]
                  font-bold
                  uppercase
                  tracking-wide
                  text-[var(--muted)]
                "
                >{translate("Description")}</p>

                <p className="text-sm text-[var(--text)]">
                  {expense.description || "—"}
                </p>
              </div>

              {/* Amount Breakdown */}
              <div className="mb-7">
                <p
                  className="
                  mb-2
                  border-b
                  border-[var(--border)]
                  pb-1.5
                  text-[11px]
                  font-bold
                  uppercase
                  tracking-wide
                  text-[var(--muted)]
                "
                >{translate("Amount Breakdown")}</p>

                <div
                  className="
                  overflow-hidden
                  rounded-lg
                  border
                  border-[var(--border)]
                "
                >
                  <div
                    className="
                    flex
                    justify-between
                    border-b
                    border-[var(--border)]
                    px-4
                    py-3
                    text-sm
                  "
                  >
                    <span className="text-[var(--muted)]">{translate("USD Amount")}</span>

                    <span className="font-semibold text-[var(--text)]">
                      ${formatMoney(expense.amount_usd)}
                    </span>
                  </div>

                  <div
                    className="
                    flex
                    justify-between
                    border-b
                    border-[var(--border)]
                    px-4
                    py-3
                    text-sm
                  "
                  >
                    <span className="text-[var(--muted)]">{translate("AFN Amount")}</span>

                    <span className="font-semibold text-[var(--text)]">{"" + "AFN" + " "}{formatMoney(expense.amount_afn)}
                    </span>
                  </div>

                  <div
                    className="
                    flex
                    justify-between
                    border-b
                    border-[var(--border)]
                    px-4
                    py-3
                    text-sm
                  "
                  >
                    <span className="text-[var(--muted)]">{translate("Exchange Rate")}</span>

                    <span className="font-semibold text-[var(--text)]">
                      {expense.exchange_rate || "—"}
                    </span>
                  </div>

                  <div
                    className="
                    flex
                    justify-between
                    border-b
                    border-[var(--border)]
                    bg-[var(--hover)]
                    px-4
                    py-3
                    text-sm
                  "
                  >
                    <span className="font-bold text-[var(--text)]">{translate("Total AFN EQ")}</span>

                    <span className="font-bold text-[var(--text)]">{"" + "AFN" + " "}{formatMoney(totalAfn)}
                    </span>
                  </div>

                  <div
                    className="
                    flex
                    justify-between
                    bg-[var(--text)]
                    px-4
                    py-3.5
                  "
                  >
                    <span className="font-semibold text-white/80">{translate("Total USD EQ")}</span>

                    <span className="text-lg font-extrabold text-white">
                      ${formatMoney(totalUsd)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Contract History */}
              {contractSummary && (
                <div className="mb-7">
                  <p
                    className="
                    mb-2
                    border-b
                    border-[var(--border)]
                    pb-1.5
                    text-[11px]
                    font-bold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Contract Payment History")}</p>

                  <p
                    className="
                    mb-3
                    text-sm
                    font-semibold
                    text-[var(--text)]
                  "
                  >
                    {expense.contract_label || translate("Contract")}
                  </p>

                  <div className="space-y-3">
                    {contractHistoryRows.map((row) => (
                      <div
                        key={row.currency}
                        className="
                          overflow-hidden
                          rounded-lg
                          border
                          border-[var(--border)]
                        "
                      >
                        <div
                          className="
                          flex
                          justify-between
                          border-b
                          border-[var(--border)]
                          px-4
                          py-3
                          text-sm
                        "
                        >
                          <span className="text-[var(--muted)]">{translate("Recorded contract payments (")}{row.currency})
                          </span>

                          <span className="font-semibold text-[var(--text)]">
                            {row.symbol}
                            {formatMoney(row.payments)}
                          </span>
                        </div>

                        <div
                          className="
                          flex
                          justify-between
                          border-b
                          border-[var(--border)]
                          px-4
                          py-3
                          text-sm
                        "
                        >
                          <span className="text-[var(--muted)]">{translate("Linked approved expenses (")}{row.currency})
                          </span>

                          <span className="font-semibold text-[var(--text)]">
                            {row.symbol}
                            {formatMoney(row.expenses)}
                          </span>
                        </div>

                        <div
                          className="
                          flex
                          justify-between
                          bg-[var(--text)]
                          px-4
                          py-3.5
                          text-sm
                        "
                        >
                          <span className="font-semibold text-white/80">{translate("Total paid to contract (")}{row.currency})
                          </span>

                          <span className="text-lg font-extrabold text-white">
                            {row.symbol}
                            {formatMoney(row.total)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Remarks */}
              {expense.remarks && (
                <div className="mb-7">
                  <p
                    className="
                    mb-2
                    border-b
                    border-[var(--border)]
                    pb-1.5
                    text-[11px]
                    font-bold
                    uppercase
                    tracking-wide
                    text-[var(--muted)]
                  "
                  >{translate("Remarks")}</p>

                  <p className="text-sm text-[var(--text)]">
                    {expense.remarks}
                  </p>
                </div>
              )}

              {/* Signatures */}
              <div
                className="
                mt-14
                grid
                grid-cols-2
                gap-6
                sm:grid-cols-4
              "
              >
                {[
                  {
                    role: translate("Prepared By"),
                    name: preparedBy,
                  },
                  {
                    role: "Checked By",
                    name: "Name & Signature",
                  },
                  {
                    role: translate("Approved By"),
                    name: approvedBy,
                  },
                  {
                    role: translate("Received By"),
                    name: "Name & Signature",
                  },
                ].map((item) => (
                  <div key={item.role} className="text-center">
                    <div
                      className="
                      mb-2
                      h-12
                      border-b-2
                      border-[var(--muted)]
                    "
                    />

                    <p
                      className="
                      text-xs
                      font-bold
                      uppercase
                      tracking-wide
                      text-[var(--text)]
                    "
                    >
                      {item.role}
                    </p>

                    <p
                      className="
                      mt-0.5
                      text-[10px]
                      text-[var(--muted)]
                    "
                    >
                      {item.name}
                    </p>
                  </div>
                ))}
              </div>

              {/* Footer */}
              <PrintBrandFooter fallback="This is a system-generated document." />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
