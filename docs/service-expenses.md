# Service Expense Management

Implemented in the existing Django `apartment_services` app and React Services workspace. Existing collection, construction expense, apartment sale and payroll ledgers remain separate.

## Open the module

- Manager: `/manager/service-expenses`
- Data entry: `/data-entry/service-expenses`
- Details: append `/<expense-id>` to either route.
- Manager navigation: More → Finance → Service Expenses.
- Built-in managers receive expense and reporting permissions. Administrators can also manage categories. Data-entry and custom roles require explicit grants in the existing permission screen.

## Models and migrations

Five models were added in `backend/apartment_services/expense_models.py` and registered through the existing models module:

| Model | Purpose |
| --- | --- |
| ServiceExpense | Expense amount, category, currency, date, selection intent, creator and cancellation |
| ServiceExpenseCategory | Configurable name, description and active state |
| ServiceExpenseAllocation | Exactly one project or apartment target, plus its share |
| ServiceExpensePayment | Independent, immutable payment entry with receipt, date, method, idempotency key and reversal metadata |
| ServiceExpenseAttachment | Receipt/document uploads using the existing file validators |

Amounts use DecimalField with two decimal places. Constraints protect positive expense/payment amounts, non-negative allocations, unique targets and exactly one target per allocation. Financial target foreign keys use PROTECT.

Migrations created and applied locally:

- `accounts/0015_seed_service_expense_permissions.py`
- `apartment_services/0002_serviceexpensecategory_serviceexpense_and_more.py`
- `apartment_services/0003_seed_service_expense_categories.py`

Nine initial categories and nine permission keys are seeded. No pending local migrations remain. Other environments must run `python manage.py migrate`.

## API

All paths below start with `/api/services/`.

| Endpoint | Methods / behavior |
| --- | --- |
| `expenses/` | GET paginated list; POST create, optionally with an atomic initial payment |
| `expenses/<id>/` | GET details; PUT/PATCH edit; DELETE performs reason-required cancellation |
| `expenses/options/` | GET scoped projects, apartments, currencies, payment methods and allocation scopes |
| `expenses/<id>/payments/` | GET history; POST payment |
| `expenses/<id>/payments/<payment-id>/reverse/` | POST a reversal with a required reason |
| `expenses/<id>/attachments/` | GET attachments; POST multipart file |
| `expenses/<id>/cancel/` | POST cancellation with a required reason |
| `expenses/<id>/history/` | GET existing AuditLog records and financial snapshots |
| `expenses/summary/` | GET financial overview and grouped reports |
| `expenses/reports/` | GET the same filtered report data |
| `expenses/export/?export=csv` | GET CSV export |
| `expenses/export/?export=xlsx` | GET Excel export with overview and grouped sheets |
| `expense-categories/` | GET categories; POST category |
| `expense-categories/<id>/` | GET; PUT/PATCH category, including activation/deactivation |

Filters: search, project, apartment, category, currency, payment_status, allocation_scope, state, period, date_from and date_to. List pagination supports page and page_size, capped at 100. Date presets are today, week, month, year and custom.

Permissions are enforced by the existing RBACPermission architecture. Project assignments constrain reads and writes. A mixed expense is visible to a restricted user only when every target project is available to that user; unallocated expenses are limited to their creator unless the user has projects.view. A creator with create permission may attach files to their own expense; attaching to another expense requires update permission.

## Allocation behavior

Supported scopes: company-wide/unallocated, selected projects, all available projects, selected apartments, all available apartments, all apartments within selected projects and custom project/apartment combinations.

- Equal distribution divides integer cents, then assigns any remainder in target order. For example, 0.10 across three targets becomes 0.04, 0.03 and 0.03.
- Manual amounts may differ and may leave part or all of the expense unallocated.
- The fully_allocated flag requires allocation totals to equal the expense amount.
- Duplicate targets, negative shares, excess precision, unavailable targets and totals exceeding the expense are rejected.
- All-target scopes save explicit target snapshots. Adding a project/apartment later does not change historical expenses. Ordinary edits and amount-only edits retain those saved targets.
- A project target records only its own share. Apartment shares are separate explicit records. The project report has distinct project-level and apartment-level columns, and adds each share once.
- Changing allocation replaces its rows inside the expense transaction and preserves before/after snapshots in AuditLog.

The form provides searchable project/apartment selections, per-project apartment filters, select-all/clear actions, equal/manual controls and live total/target/allocated/unallocated figures. Editing metadata preserves saved allocation configuration unless the user explicitly changes it.

## Payments and financial calculations

Creating or editing allocations never records a payment. Payment status, paid total and remaining amount derive from active payment entries.

- Remaining expense amount = expense amount − active expense payments.
- Remaining service balance = collected ServicePayment amounts − actual ServiceExpensePayment cash movements.
- Allocations are never used as cash transactions or multiplied into expense totals.
- AFN and USD totals remain separate; no implicit exchange-rate conversion occurs.
- Expense totals use expense_date. Collections and outgoing payments use payment_date. Reversals contribute a negative outgoing cash movement on their reversal date.
- Outstanding recognized expenses use payments effective through the selected end date; without an end date they use current effective payments.
- Project/apartment filters identify matching expenses. Overview/category totals count each matching expense in full once; project/apartment breakdowns show the attributed shares. This distinction is also explained in the report UI.
- Date entry/display reuse the services Gregorian/Shamsi configuration. Financial day boundaries use Asia/Kabul, configurable through SERVICE_FINANCE_TIME_ZONE. Weeks begin Saturday; month/year presets follow the selected service calendar and run through today.

Payments use idempotency keys and expense row locks. Expense/target changes and initial payments are atomic. Changing currency after any recorded payment is rejected, and the expense amount cannot fall below active payments.

Cancellation preserves the expense, attachments, allocation snapshot, payments and audit records. Active payments must be reversed first. Reversals retain their original payment and record the user, time and reason; no payment edit/delete endpoint is exposed. Categories are deactivated rather than deleted.

## Frontend components

Added under `frontend/src/manager/Services/`:

- ServiceExpensesPage: filters, summary cards, paginated list, reports, export controls and deep-linked details.
- ServiceExpenseForm: five form sections, optional initial payment and attachment uploads.
- ExpenseAllocationEditor: interactive allocation configuration and reusable labelled controls.
- ServiceExpenseDetail: information, allocation breakdown, payments, receipts, cancellation/reversal dialogs and audit history.
- ServiceExpenseCategories: create/edit/activate/deactivate categories.
- ServiceExpenseReports: financial cards and category/project/apartment breakdowns.
- expenseAllocation.js: integer-cent previews, validation, target labels and request keys.

Uses existing theme variables, buttons, cards, modal/confirmation components, authentication, Axios client and calendar controls. Existing uncommitted project work was preserved.

## Verification

- Full Django suite: **215 passed**.
- After final backend review fixes and six additional regression cases: **50 service tests passed**, including the existing apartment service-payment tests.
- Full frontend suite: **187 passed across 36 files**.
- After the final accessible-label fix: **36 service UI tests passed across two files**.
- Final production frontend build: **passed**. Vite also reports its non-blocking large-bundle advisory.
- Django system check and migration consistency check: **passed**.
- Local migration application: **passed**, with nine categories, nine permissions, no expense fixtures inserted and no pending migrations.
- Headless Edge checks at **1440×1000, 768×1024 and 390×844**: list, custom allocation selection and expense details passed; no horizontal document overflow or browser exceptions. Browser checks used isolated API fixtures; API behavior was exercised separately by Django tests.
- Changed-file whitespace checks: **passed**.

Tests cover allocation scopes, cross-project targets, cent rounding, manual/full/partial allocation, invalid totals, payment balance/status, idempotency, initial-payment rollback, currency protection, date-based cash flow, reversals, cancellation, exports, categories, attachments, assignment/RBAC boundaries, edits, history and Gregorian/Shamsi dates.

## Chosen business rules

Partial and entirely unallocated expenses are allowed. Cancellation always preserves records. Reversal represents a cash correction/refund dated today. All-target selections are snapshots. Mixed expenses require access to every associated project. These choices are explicit implementation rules and can be adjusted if the company's accounting policy differs.
