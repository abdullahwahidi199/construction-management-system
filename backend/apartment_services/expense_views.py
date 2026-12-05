from django.db import transaction
from django.db.models import DecimalField, F, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from accounts.permissions import RBACPermission
from accounts.services import has_permission
from audit.models import AuditLog
from common.calendar_utils import format_calendar_datetime, get_module_calendar
from project.models import Apartment, ApartmentPayment, Project
from subcontractor.pagination import StandardPagination
from .expense_models import ServiceExpense, ServiceExpenseCategory, ServiceExpensePayment
from .expense_serializers import (ServiceExpenseSerializer, ServiceExpenseCategorySerializer,
                                  ExpensePaymentSerializer, AttachmentSerializer, ReasonSerializer)
from .expense_services import available_projects, scope_expenses, record_history, snapshot, add_payment
from .expense_reports import date_bounds, apply_dates, report_data, export_report

MONEY = DecimalField(max_digits=15, decimal_places=2)


def expense_queryset():
    return ServiceExpense.objects.select_related("category", "created_by", "cancelled_by").prefetch_related(
        "selected_projects", "allocations__project", "allocations__apartment__project",
        "payments__recorded_by", "attachments")


def id_parameter(params, key):
    value = params.get(key)
    if value and (not value.isascii() or not value.isdigit() or int(value) < 1):
        raise ValidationError({key: "Select a valid ID."})
    return value


class ServiceExpenseCategoryViewSet(mixins.CreateModelMixin, mixins.UpdateModelMixin,
                                    mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    queryset = ServiceExpenseCategory.objects.all()
    serializer_class = ServiceExpenseCategorySerializer
    permission_classes = [RBACPermission]
    rbac_resource = "service_expense_categories"
    rbac_action_permissions = {
        "list": ("service_expenses.view", "service_expenses.create", "service_expenses.update", "service_expense_reports.view", "service_expense_categories.manage"),
        "retrieve": ("service_expenses.view", "service_expense_categories.manage"),
        "create": ("service_expense_categories.manage",),
        "update": ("service_expense_categories.manage",),
        "partial_update": ("service_expense_categories.manage",),
    }

    @transaction.atomic
    def perform_create(self, serializer):
        category = serializer.save()
        from audit.utils import create_audit_log
        create_audit_log(user=self.request.user, action="service_expense_category.create",
                        model_name="ServiceExpenseCategory", object_id=category.pk, new_data=serializer.data)

    @transaction.atomic
    def perform_update(self, serializer):
        old = ServiceExpenseCategorySerializer(serializer.instance).data
        category = serializer.save()
        from audit.utils import create_audit_log
        create_audit_log(user=self.request.user, action="service_expense_category.update",
                        model_name="ServiceExpenseCategory", object_id=category.pk, old_data=old, new_data=serializer.data)


class ServiceExpenseViewSet(mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.ListModelMixin,
                            mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = ServiceExpenseSerializer
    permission_classes = [RBACPermission]
    pagination_class = StandardPagination
    rbac_resource = "service_expenses"
    rbac_action_permissions = {
        "options_data": ("service_expenses.view", "service_expenses.create", "service_expenses.update", "service_expense_reports.view"),
        "payments": {"GET": ("service_expenses.view",), "POST": ("service_expense_payments.record",)},
        "reverse_payment": ("service_expense_payments.reverse",),
        "attachments": {"GET": ("service_expenses.view",), "POST": ("service_expenses.update", "service_expenses.create")},
        "cancel": ("service_expenses.cancel",),
        "destroy": ("service_expenses.cancel",),
        "history": ("service_expenses.view",),
        "summary": ("service_expense_reports.view",),
        "reports": ("service_expense_reports.view",),
        "export": ("service_expense_reports.export",),
    }

    def get_queryset(self):
        query = scope_expenses(expense_queryset(), self.request.user)
        if self.action == "list":
            query = self.filter_expenses(query)
            query = apply_dates(query, "expense_date", date_bounds(self.request))
        return query

    def filter_expenses(self, query, include_cancelled=False):
        params = self.request.query_params
        for key, lookup in (("category", "category_id"),):
            if id_parameter(params, key):
                query = query.filter(**{lookup: params[key]})
        if id_parameter(params, "project"):
            matched = ServiceExpense.objects.filter(
                Q(allocations__project_id=params["project"]) |
                Q(allocations__apartment__project_id=params["project"])).values("pk")
            query = query.filter(pk__in=matched)
        if id_parameter(params, "apartment"):
            query = query.filter(pk__in=ServiceExpense.objects.filter(allocations__apartment_id=params["apartment"]).values("pk"))
        if params.get("search"):
            query = query.filter(Q(title__icontains=params["search"]) | Q(description__icontains=params["search"]) | Q(reference_number__icontains=params["search"]))
        currency = params.get("currency")
        if currency:
            if currency not in dict(Project.CURRENCY_CHOICES):
                raise ValidationError({"currency": "Select a supported currency."})
            query = query.filter(currency=currency)
        scope = params.get("allocation_scope")
        if scope:
            if scope not in ServiceExpense.Scope.values:
                raise ValidationError({"allocation_scope": "Select a valid scope."})
            query = query.filter(allocation_scope=scope)
        payment_status = params.get("payment_status")
        if payment_status:
            paid = ServiceExpensePayment.objects.filter(expense_id=OuterRef("pk"), reversed_at__isnull=True).values("expense_id").annotate(total=Sum("amount")).values("total")
            query = query.annotate(_paid=Coalesce(Subquery(paid, output_field=MONEY), Value(0), output_field=MONEY))
            if payment_status == "UNPAID":
                query = query.filter(_paid=0)
            elif payment_status == "PARTIAL":
                query = query.filter(_paid__gt=0, _paid__lt=F("amount"))
            elif payment_status == "PAID":
                query = query.filter(_paid__gte=F("amount"))
            else:
                raise ValidationError({"payment_status": "Select a valid payment status."})
        state = params.get("state", "all" if include_cancelled else "active")
        if state not in ("all", "active", "cancelled"):
            raise ValidationError({"state": "Choose active, cancelled or all."})
        if state != "all":
            query = query.filter(cancelled_at__isnull=state == "active")
        return query

    @action(detail=False, methods=["get"], url_path="options")
    def options_data(self, request):
        projects = available_projects(request.user).order_by("name", "pk")
        apartments = Apartment.objects.filter(project__in=projects).select_related("project", "building").order_by("project_id", "apartment_number", "pk")
        return Response({
            "projects": list(projects.values("id", "name")),
            "apartments": [{"id": a.pk, "project": a.project_id, "project_name": a.project.name,
                            "building_name": a.building.name, "apartment_number": a.apartment_number} for a in apartments],
            "currencies": [{"value": value, "label": label} for value, label in Project.CURRENCY_CHOICES],
            "payment_methods": [{"value": value, "label": label} for value, label in ApartmentPayment.Method.choices],
            "allocation_scopes": [{"value": value, "label": label} for value, label in ServiceExpense.Scope.choices],
        })

    @action(detail=True, methods=["get", "post"])
    def payments(self, request, pk=None):
        expense = self.get_object()
        if request.method == "GET":
            return Response(ExpensePaymentSerializer(expense.payments.all(), many=True, context=self.get_serializer_context()).data)
        serializer = ExpensePaymentSerializer(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        payment, created = add_payment(expense=expense, user=request.user, data=dict(serializer.validated_data))
        return Response(ExpensePaymentSerializer(payment, context=self.get_serializer_context()).data,
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="payments/(?P<payment_id>[^/.]+)/reverse")
    @transaction.atomic
    def reverse_payment(self, request, pk=None, payment_id=None):
        expense = ServiceExpense.objects.select_for_update().get(pk=self.get_object().pk)
        serializer = ReasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = get_object_or_404(ServiceExpensePayment, expense=expense, pk=payment_id)
        if payment.reversed_at:
            raise ValidationError("This payment is already reversed.")
        old = snapshot(expense)
        payment.reversed_at = timezone.now()
        payment.reversed_by = request.user
        payment.reversal_reason = serializer.validated_data["reason"]
        payment.save(update_fields=["reversed_at", "reversed_by", "reversal_reason"])
        record_history(expense, request.user, "payment_reverse", old, {"payment": payment.pk, "amount": str(payment.amount), "reason": payment.reversal_reason})
        return Response(ExpensePaymentSerializer(payment, context=self.get_serializer_context()).data)

    @action(detail=True, methods=["get", "post"])
    @transaction.atomic
    def attachments(self, request, pk=None):
        expense = ServiceExpense.objects.select_for_update().get(pk=self.get_object().pk)
        if request.method == "GET":
            return Response(AttachmentSerializer(expense.attachments.all(), many=True, context=self.get_serializer_context()).data)
        if expense.cancelled_at:
            raise ValidationError("Cancelled expenses cannot be changed.")
        if not has_permission(request.user, "service_expenses.update") and expense.created_by_id != request.user.pk:
            raise PermissionDenied("You can only attach files to expenses you created.")
        serializer = AttachmentSerializer(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        file = serializer.validated_data["file"]
        attachment = serializer.save(expense=expense, name=file.name[:255], uploaded_by=request.user)
        record_history(expense, request.user, "attachment", extra={"attachment": attachment.pk, "name": attachment.name})
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def cancel(self, request, pk=None):
        expense = ServiceExpense.objects.select_for_update().get(pk=self.get_object().pk)
        serializer = ReasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if expense.cancelled_at:
            raise ValidationError("This expense is already cancelled.")
        if expense.total_paid:
            raise ValidationError("Reverse active payments before cancelling this expense.")
        old = snapshot(expense)
        expense.cancelled_at = timezone.now()
        expense.cancelled_by = request.user
        expense.cancellation_reason = serializer.validated_data["reason"]
        expense.save(update_fields=["cancelled_at", "cancelled_by", "cancellation_reason", "updated_at"])
        record_history(expense, request.user, "cancel", old)
        return Response(self.get_serializer(expense).data)

    def destroy(self, request, *args, **kwargs):
        return self.cancel(request, pk=kwargs.get("pk"))

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        expense = self.get_object()
        calendar = get_module_calendar("services", request=request)
        rows = AuditLog.objects.filter(model_name="ServiceExpense", object_id=str(expense.pk)).select_related("user").order_by("-timestamp", "-pk")
        return Response([{"id": row.pk, "action": row.action,
                          "timestamp": format_calendar_datetime(row.timestamp, calendar),
                          "user": row.user.get_username() if row.user else "",
                          "old_data": row.old_data, "new_data": row.new_data, "metadata": row.extra_metadata} for row in rows])

    def financial_data(self):
        query = self.filter_expenses(self.get_queryset(), include_cancelled=True)
        return query, report_data(self.request, query, date_bounds(self.request))

    @action(detail=False, methods=["get"])
    def summary(self, request):
        _, report = self.financial_data()
        return Response(report)

    @action(detail=False, methods=["get"])
    def reports(self, request):
        _, report = self.financial_data()
        return Response(report)

    @action(detail=False, methods=["get"])
    def export(self, request):
        query, report = self.financial_data()
        query = apply_dates(query, "expense_date", date_bounds(request))
        return export_report(query, report, lambda obj: self.get_serializer(obj), request.query_params.get("export", "csv"))
