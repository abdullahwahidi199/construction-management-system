from decimal import Decimal
import uuid
from django.db import transaction
from accounts.services import has_permission
from rest_framework import serializers
from common.serializers import CalendarModelSerializer
from .expense_models import (
    ServiceExpense, ServiceExpenseAllocation, ServiceExpenseAttachment,
    ServiceExpenseCategory, ServiceExpensePayment,
)
from .expense_services import save_expense, add_payment


class ServiceExpenseCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceExpenseCategory
        fields = ["id", "name", "description", "is_active", "created_at"]
        read_only_fields = ["created_at"]

    def validate_name(self, value):
        query = ServiceExpenseCategory.objects.filter(name__iexact=value.strip())
        if self.instance:
            query = query.exclude(pk=self.instance.pk)
        if query.exists():
            raise serializers.ValidationError("A category with this name already exists.")
        return value.strip()


class AllocationInputSerializer(serializers.Serializer):
    project = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    apartment = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal("0"), required=False, default=Decimal("0"))

    def validate(self, attrs):
        if bool(attrs.get("project")) == bool(attrs.get("apartment")):
            raise serializers.ValidationError("Select exactly one project or apartment per target.")
        return attrs


class AllocationSerializer(serializers.ModelSerializer):
    scope = serializers.SerializerMethodField()
    project_name = serializers.SerializerMethodField()
    project_id = serializers.SerializerMethodField()
    apartment_number = serializers.CharField(source="apartment.apartment_number", read_only=True, default="")

    class Meta:
        model = ServiceExpenseAllocation
        fields = ["id", "project", "apartment", "scope", "project_id", "project_name", "apartment_number", "amount"]

    def get_scope(self, obj):
        return "PROJECT" if obj.project_id else "APARTMENT"

    def get_project_id(self, obj):
        return obj.project_id or obj.apartment.project_id

    def get_project_name(self, obj):
        return obj.project.name if obj.project_id else obj.apartment.project.name


class ExpensePaymentSerializer(CalendarModelSerializer):
    calendar_module = "services"
    idempotency_key = serializers.UUIDField(required=False, write_only=True, default=uuid.uuid4)
    recorded_by_name = serializers.CharField(source="recorded_by.get_username", read_only=True, default="")

    class Meta:
        model = ServiceExpensePayment
        fields = ["id", "receipt_number", "amount", "currency", "payment_date", "payment_method",
                  "reference_number", "notes", "idempotency_key", "recorded_by_name", "created_at",
                  "reversed_at", "reversal_reason"]
        read_only_fields = ["receipt_number", "recorded_by_name", "created_at", "reversed_at", "reversal_reason"]


class AttachmentSerializer(CalendarModelSerializer):
    calendar_module = "services"

    class Meta:
        model = ServiceExpenseAttachment
        fields = ["id", "file", "name", "created_at"]
        read_only_fields = ["name", "created_at"]


class ServiceExpenseSerializer(CalendarModelSerializer):
    calendar_module = "services"
    initial_payment = ExpensePaymentSerializer(required=False, write_only=True)
    project_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), required=False, write_only=True)
    allocations = AllocationInputSerializer(many=True, required=False, write_only=True)
    allocation_breakdown = AllocationSerializer(source="allocations", many=True, read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    created_by_name = serializers.CharField(source="created_by.get_username", read_only=True, default="")
    payments = ExpensePaymentSerializer(many=True, read_only=True)
    attachments = AttachmentSerializer(many=True, read_only=True)
    total_paid = serializers.DecimalField(max_digits=15, decimal_places=2, read_only=True)
    remaining_amount = serializers.DecimalField(max_digits=15, decimal_places=2, read_only=True)
    allocated_amount = serializers.DecimalField(max_digits=15, decimal_places=2, read_only=True)
    unallocated_amount = serializers.DecimalField(max_digits=15, decimal_places=2, read_only=True)
    payment_status = serializers.CharField(read_only=True)

    class Meta:
        model = ServiceExpense
        fields = ["id", "title", "category", "category_name", "description", "amount", "currency",
                  "expense_date", "reference_number", "notes", "allocation_scope", "allocation_method",
                  "fully_allocated", "initial_payment", "project_ids", "selected_projects", "allocations", "allocation_breakdown",
                  "total_paid", "remaining_amount", "allocated_amount", "unallocated_amount", "payment_status",
                  "payments", "attachments", "created_by", "created_by_name", "created_at", "updated_at",
                  "cancelled_at", "cancelled_by", "cancellation_reason"]
        read_only_fields = ["selected_projects", "created_by", "created_at", "updated_at", "cancelled_at",
                            "cancelled_by", "cancellation_reason"]

    @transaction.atomic
    def create(self, validated_data):
        initial = validated_data.pop("initial_payment", None)
        user = self.context["request"].user
        if initial and not has_permission(user, "service_expense_payments.record"):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You cannot record expense payments.")
        expense = save_expense(user=user, data=validated_data)
        if initial:
            add_payment(expense=expense, user=user, data=initial)
        return expense

    def update(self, instance, validated_data):
        if "initial_payment" in validated_data:
            raise serializers.ValidationError({"initial_payment": "Use the payments endpoint for an existing expense."})
        return save_expense(user=self.context["request"].user, data=validated_data, instance=instance)


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=2000, allow_blank=False, trim_whitespace=True)
