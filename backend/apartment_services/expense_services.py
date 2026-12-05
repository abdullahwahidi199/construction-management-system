"""Allocation and financial mutations. Call with an expense row lock for updates."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.services import has_permission
from audit.utils import create_audit_log
from project.models import Apartment, Project
from .expense_models import ServiceExpense, ServiceExpenseAllocation, ServiceExpensePayment

ZERO = Decimal("0.00")


def available_projects(user):
    projects = Project.objects.all()
    if not has_permission(user, "projects.view"):
        projects = projects.filter(user_assignments__user=user)
    return projects.distinct()


def scope_expenses(queryset, user):
    if has_permission(user, "projects.view"):
        return queryset
    ids = available_projects(user).values("pk")
    # A mixed expense must never reveal another project's financial information.
    forbidden = ServiceExpenseAllocation.objects.exclude(
        project_id__in=ids
    ).exclude(apartment__project_id__in=ids).values("expense_id")
    return queryset.exclude(pk__in=forbidden).filter(
        models_scope(user, ids)
    ).distinct()


def models_scope(user, ids):
    from django.db.models import Q
    return (Q(allocations__project_id__in=ids) |
            Q(allocations__apartment__project_id__in=ids) |
            Q(created_by=user, allocations__isnull=True))


def snapshot(expense):
    return {
        "title": expense.title, "category": expense.category_id,
        "amount": str(expense.amount), "currency": expense.currency,
        "expense_date": expense.expense_date.isoformat(),
        "description": expense.description, "notes": expense.notes,
        "reference_number": expense.reference_number,
        "allocation_scope": expense.allocation_scope,
        "allocation_method": expense.allocation_method,
        "fully_allocated": expense.fully_allocated,
        "selected_projects": list(expense.selected_projects.values_list("pk", flat=True)),
        "allocations": [{"project": a.project_id, "apartment": a.apartment_id, "amount": str(a.amount)} for a in expense.allocations.all()],
        "cancelled_at": expense.cancelled_at, "cancellation_reason": expense.cancellation_reason,
    }


def record_history(expense, user, action, old=None, extra=None):
    create_audit_log(user=user, action=f"service_expense.{action}",
                     model_name="ServiceExpense", object_id=expense.pk,
                     object_repr=expense.title, old_data=old or {},
                     new_data=snapshot(expense), extra_metadata={"is_financial": True, **(extra or {})})


def build_allocations(*, user, amount, scope, method, projects, rows, fully_allocated):
    allowed = set(available_projects(user).values_list("pk", flat=True))
    if len(projects) != len(set(projects)):
        raise ValidationError({"project_ids": "Duplicate projects are not allowed."})
    if not set(projects).issubset(allowed):
        raise ValidationError({"project_ids": "A selected project is not available to you."})
    S = ServiceExpense.Scope
    explicit = [(r.get("project"), r.get("apartment"), r.get("amount", ZERO)) for r in rows]
    if scope == S.COMPANY:
        if projects or explicit or fully_allocated:
            raise ValidationError({"allocations": "Company-wide expenses must remain unallocated."})
        return []
    if scope == S.ALL_PROJECTS:
        if projects:
            raise ValidationError({"project_ids": "All projects does not accept a selected project list."})
        targets = [(pk, None) for pk in sorted(allowed)]
    elif scope in (S.ALL_APARTMENTS, S.PROJECT_APARTMENTS):
        if scope == S.ALL_APARTMENTS and projects:
            raise ValidationError({"project_ids": "Use apartments in selected projects for a project filter."})
        if scope == S.PROJECT_APARTMENTS and not projects:
            raise ValidationError({"project_ids": "Select at least one project."})
        targets = [(None, pk) for pk in Apartment.objects.filter(
            project_id__in=projects if scope == S.PROJECT_APARTMENTS else allowed
        ).order_by("pk").values_list("pk", flat=True)]
    elif scope == S.PROJECTS:
        if not projects:
            raise ValidationError({"project_ids": "Select at least one project."})
        targets = [(pk, None) for pk in projects]
    else:
        targets = [(p, a) for p, a, _ in explicit]
        if scope == S.APARTMENTS and any(p is not None for p, _ in targets):
            raise ValidationError({"allocations": "Select apartment targets only."})
        if projects:
            raise ValidationError({"project_ids": "Use explicit allocation rows for custom targets."})

    if not targets:
        raise ValidationError({"allocations": "No allocation targets are available."})
    if len(targets) != len(set(targets)):
        raise ValidationError({"allocations": "Duplicate allocation targets are not allowed."})
    apt_ids = {a for _, a in targets if a is not None}
    permitted_apartments = set(Apartment.objects.filter(pk__in=apt_ids, project_id__in=allowed).values_list("pk", flat=True))
    if apt_ids != permitted_apartments or any(p is not None and p not in allowed for p, _ in targets):
        raise ValidationError({"allocations": "An allocation target is unavailable."})
    if method == ServiceExpense.Method.EQUAL:
        if explicit and {(p, a) for p, a, _ in explicit} != set(targets):
            raise ValidationError({"allocations": "Allocation rows must match the selected scope."})
        cents = int(amount * 100)
        share, remainder = divmod(cents, len(targets))
        amounts = [Decimal(share + (index < remainder)) / 100 for index in range(len(targets))]
    else:
        provided = {(p, a): value for p, a, value in explicit}
        if len(provided) != len(explicit) or set(provided) != set(targets):
            raise ValidationError({"allocations": "Provide exactly one manual amount for every selected target."})
        amounts = [provided[target] for target in targets]
    total = sum(amounts, ZERO)
    if total > amount or (fully_allocated and total != amount):
        raise ValidationError({"allocations": "Allocated total must not exceed the expense and must equal it when fully allocated."})
    return [{"project_id": p, "apartment_id": a, "amount": value} for (p, a), value in zip(targets, amounts)]


@transaction.atomic
def save_expense(*, user, data, instance=None):
    rows = data.pop("allocations", None)
    projects = data.pop("project_ids", None)
    if instance:
        instance = scope_expenses(ServiceExpense.objects.select_for_update(), user).get(pk=instance.pk)
        if instance.cancelled_at:
            raise ValidationError("Cancelled expenses cannot be edited.")
        old = snapshot(instance)
        if data.get("currency", instance.currency) != instance.currency and instance.payments.exists():
            raise ValidationError({"currency": "Currency is locked after a payment has been recorded."})
        if data.get("amount", instance.amount) < instance.total_paid:
            raise ValidationError({"amount": "Expense amount cannot be less than its active payments."})
        allocation_fields = {"amount", "allocation_scope", "allocation_method", "fully_allocated"}
        rebuild = rows is not None or projects is not None or bool(allocation_fields.intersection(data))
        if rebuild:
            scope = data.get("allocation_scope", instance.allocation_scope)
            # Existing expanded targets are snapshots. Do not re-expand an 'all' scope on a simple edit.
            scope_changed = scope != instance.allocation_scope or projects is not None
            if not scope_changed and rows is None:
                existing = [{"project": a.project_id, "apartment": a.apartment_id, "amount": a.amount} for a in instance.allocations.all()]
                effective_scope = (ServiceExpense.Scope.CUSTOM if existing else ServiceExpense.Scope.COMPANY)
                effective_projects = []
                rows = existing
            else:
                effective_scope = scope
                effective_projects = (projects if projects is not None else list(instance.selected_projects.values_list("pk", flat=True))) if scope in (ServiceExpense.Scope.PROJECTS, ServiceExpense.Scope.PROJECT_APARTMENTS) else []
                rows = rows or []
        for field, value in data.items():
            setattr(instance, field, value)
        expense = instance
    else:
        old = None
        rebuild = True
        expense = ServiceExpense(**data, created_by=user)
        effective_scope = expense.allocation_scope
        effective_projects = projects or []
        rows = rows or []
    if not expense.category.is_active and (not instance or old["category"] != expense.category_id):
        raise ValidationError({"category": "Select an active category."})
    if rebuild:
        expanded = build_allocations(user=user, amount=expense.amount, scope=effective_scope,
            method=expense.allocation_method, projects=effective_projects, rows=rows,
            fully_allocated=expense.fully_allocated)
    expense.save()
    if projects is not None:
        expense.selected_projects.set(projects)
    elif instance and "allocation_scope" in data and expense.allocation_scope not in (ServiceExpense.Scope.PROJECTS, ServiceExpense.Scope.PROJECT_APARTMENTS):
        expense.selected_projects.clear()
    if rebuild:
        expense.allocations.all().delete()
        ServiceExpenseAllocation.objects.bulk_create([ServiceExpenseAllocation(expense=expense, **row) for row in expanded])
    record_history(expense, user, "update" if instance else "create", old)
    return expense


@transaction.atomic
def add_payment(*, expense, user, data):
    expense = scope_expenses(ServiceExpense.objects.select_for_update(), user).get(pk=expense.pk)
    key = data.get("idempotency_key")
    if key:
        previous = ServiceExpensePayment.objects.filter(idempotency_key=key).first()
        if previous:
            fields = ("amount", "currency", "payment_date", "payment_method", "reference_number", "notes")
            if previous.expense_id != expense.pk or any(getattr(previous, f) != data.get(f, "" if f in ("notes", "reference_number") else None) for f in fields):
                raise ValidationError({"idempotency_key": "This key belongs to a different payment."})
            return previous, False
    if expense.cancelled_at:
        raise ValidationError("Cancelled expenses cannot receive payments.")
    if data["currency"] != expense.currency:
        raise ValidationError({"currency": "Payment currency must match the expense."})
    if data["amount"] > expense.remaining_amount:
        raise ValidationError({"amount": "Payment exceeds the remaining balance."})
    payment = ServiceExpensePayment.objects.create(expense=expense, recorded_by=user, **data)
    record_history(expense, user, "payment", extra={"payment": payment.pk, "amount": str(payment.amount), "payment_date": payment.payment_date.isoformat()})
    return payment, True
