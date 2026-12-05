"""Reports use expense and cash ledgers independently; allocations are attribution only."""
import csv
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal
from io import BytesIO

from zoneinfo import ZoneInfo
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from accounts.services import has_permission
from common.calendar_utils import (get_module_calendar, parse_calendar_date, format_calendar_date,
                                   calendar_month_bounds, calendar_year_bounds)
from .models import ServicePayment
from .expense_models import ServiceExpensePayment
from .expense_services import available_projects

ZERO = Decimal("0.00")
SERVICE_TIMEZONE = ZoneInfo(getattr(settings, "SERVICE_FINANCE_TIME_ZONE", "Asia/Kabul"))


def service_date(value):
    return timezone.localtime(value, SERVICE_TIMEZONE).date()


def date_bounds(request):
    params = request.query_params
    calendar = get_module_calendar("services", request=request)
    today = service_date(timezone.now())
    period = params.get("period", "")
    if period == "today":
        return today, today
    if period == "week":
        return today - timedelta(days=(today.weekday() + 2) % 7), today
    if period in ("month", "year"):
        year, month, _ = map(int, format_calendar_date(today, calendar).split("-"))
        start, _ = calendar_month_bounds(year, month, calendar) if period == "month" else calendar_year_bounds(year, calendar)
        return start, today
    if period not in ("", "custom"):
        raise ValidationError({"period": "Choose today, week, month, year or custom."})
    values = []
    for field in ("date_from", "date_to"):
        value = params.get(field)
        try:
            values.append(parse_calendar_date(value, calendar) if value else None)
        except (ValueError, TypeError):
            raise ValidationError({field: "Enter a valid date."})
    if all(values) and values[0] > values[1]:
        raise ValidationError({"date_to": "End date must be on or after start date."})
    return tuple(values)


def in_range(value, bounds):
    start, end = bounds
    return (start is None or value >= start) and (end is None or value <= end)


def apply_dates(queryset, field, bounds):
    start, end = bounds
    if start:
        queryset = queryset.filter(**{f"{field}__gte": start})
    if end:
        queryset = queryset.filter(**{f"{field}__lte": end})
    return queryset


def report_data(request, related_expenses, bounds):
    params = request.query_params
    expenses = list(apply_dates(related_expenses.filter(cancelled_at__isnull=True), "expense_date", bounds))
    # Cash flow is filtered by transaction dates, independent of expense recognition dates.
    payments = ServiceExpensePayment.objects.filter(expense__in=related_expenses).select_related("expense")
    collected = ServicePayment.objects.all()
    if not has_permission(request.user, "projects.view"):
        collected = collected.filter(charge__apartment__project__in=available_projects(request.user))
    for field, lookup in (("project", "charge__apartment__project_id"), ("apartment", "charge__apartment_id")):
        if params.get(field):
            collected = collected.filter(**{lookup: params[field]})
    if params.get("currency"):
        collected = collected.filter(currency=params["currency"])
    collected = apply_dates(collected, "payment_date", bounds)
    totals = defaultdict(lambda: {"collected": ZERO, "expenses": ZERO, "paid": ZERO,
                                  "outstanding": ZERO, "unallocated": ZERO, "balance": ZERO})
    by_category, by_project, by_apartment = {}, {}, {}
    for payment in collected:
        totals[payment.currency]["collected"] += payment.amount
    for payment in payments:
        values = totals[payment.currency]
        if in_range(payment.payment_date, bounds):
            values["paid"] += payment.amount
        if payment.reversed_at and in_range(service_date(payment.reversed_at), bounds):
            values["paid"] -= payment.amount
    end = bounds[1]
    for expense in expenses:
        values = totals[expense.currency]
        paid_as_of = sum((p.amount for p in expense.payments.all()
            if (end is None or p.payment_date <= end)
            and (p.reversed_at is None or (end is not None and service_date(p.reversed_at) > end))), ZERO)
        values["expenses"] += expense.amount
        values["outstanding"] += expense.amount - paid_as_of
        values["unallocated"] += expense.unallocated_amount
        key = (expense.category_id, expense.currency)
        category = by_category.setdefault(key, {"id": expense.category_id, "name": expense.category.name, "currency": expense.currency, "amount": ZERO})
        category["amount"] += expense.amount
        for allocation in expense.allocations.all():
            project = allocation.project if allocation.project_id else allocation.apartment.project
            if params.get("project") and str(project.pk) != params["project"]:
                continue
            if params.get("apartment") and str(allocation.apartment_id) != params["apartment"]:
                continue
            key = (project.pk, expense.currency)
            project_row = by_project.setdefault(key, {"id": project.pk, "name": project.name, "currency": expense.currency,
                                                      "project_level": ZERO, "apartment_level": ZERO, "amount": ZERO})
            project_row["project_level" if allocation.project_id else "apartment_level"] += allocation.amount
            project_row["amount"] += allocation.amount
            if allocation.apartment_id:
                key = (allocation.apartment_id, expense.currency)
                apartment_row = by_apartment.setdefault(key, {"id": allocation.apartment_id,
                    "name": allocation.apartment.apartment_number, "project_name": project.name,
                    "currency": expense.currency, "amount": ZERO})
                apartment_row["amount"] += allocation.amount
    for values in totals.values():
        values["balance"] = values["collected"] - values["paid"]
    return {"totals": dict(sorted(totals.items())), "by_category": list(by_category.values()),
            "by_project": list(by_project.values()), "by_apartment": list(by_apartment.values()),
            "date_from": str(bounds[0]) if bounds[0] else None, "date_to": str(bounds[1]) if bounds[1] else None,
            "basis": "Expense totals count each matching expense once. Project/apartment breakdowns show only allocated amounts. Cash uses payment and reversal dates."}


def safe_cell(value):
    text = str(value if value is not None else "")
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text


def export_report(queryset, report, serializer, export_type):
    headers = ["Expense ID", "Title", "Category", "Currency", "Amount", "Paid", "Outstanding",
               "Expense date", "Status", "Allocation scope", "Allocated", "Unallocated", "Allocation breakdown"]
    rows = []
    for expense in queryset:
        data = serializer(expense).data
        breakdown = "; ".join(f"{a['scope']}: {a['project_name']} {a.get('apartment_number', '')} = {a['amount']}" for a in data["allocation_breakdown"])
        rows.append([expense.pk, safe_cell(expense.title), safe_cell(expense.category.name), expense.currency,
                     str(expense.amount), str(expense.total_paid), str(expense.remaining_amount), data["expense_date"],
                     "CANCELLED" if expense.cancelled_at else expense.payment_status, expense.allocation_scope,
                     str(expense.allocated_amount), str(expense.unallocated_amount), safe_cell(breakdown)])
    if export_type == "csv":
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response.write("\ufeff")
        writer = csv.writer(response)
        writer.writerow(headers)
        writer.writerows(rows)
    elif export_type == "xlsx":
        from openpyxl import Workbook
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Expenses"
        sheet.append(headers)
        for row in rows:
            sheet.append(row)
        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        summary = workbook.create_sheet("Financial overview")
        summary.append(["Currency", "Collected", "Expenses", "Actual payments", "Outstanding", "Unallocated", "Balance"])
        for currency, values in report["totals"].items():
            summary.append([currency] + [str(values[key]) for key in ("collected", "expenses", "paid", "outstanding", "unallocated", "balance")])
        for key, name in (("by_category", "Categories"), ("by_project", "Projects"), ("by_apartment", "Apartments")):
            group = workbook.create_sheet(name)
            records = report[key]
            if records:
                group.append(list(records[0]))
                for record in records:
                    group.append([safe_cell(v) for v in record.values()])
        buffer = BytesIO()
        workbook.save(buffer)
        response = HttpResponse(buffer.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    else:
        raise ValidationError({"export": "Choose csv or xlsx."})
    response["Content-Disposition"] = f'attachment; filename="service-expenses.{export_type}"'
    return response
