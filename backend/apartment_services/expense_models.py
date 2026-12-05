"""Service expense ledger, separate from apartment service collections."""
import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from project.models import ApartmentPayment, Project
from subcontractor.validators import validate_file_extension, validate_file_size

ZERO = Decimal("0.00")


def expense_receipt():
    return f"SEXP-{uuid.uuid4().hex.upper()}"


class ServiceExpenseCategory(models.Model):
    name = models.CharField(max_length=120, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class ServiceExpense(models.Model):
    class Scope(models.TextChoices):
        COMPANY = "COMPANY", "Company-wide / unallocated"
        PROJECTS = "PROJECTS", "Selected projects"
        ALL_PROJECTS = "ALL_PROJECTS", "All projects"
        APARTMENTS = "APARTMENTS", "Selected apartments"
        ALL_APARTMENTS = "ALL_APARTMENTS", "All apartments"
        PROJECT_APARTMENTS = "PROJECT_APARTMENTS", "All apartments in selected projects"
        CUSTOM = "CUSTOM", "Projects and apartments"

    class Method(models.TextChoices):
        EQUAL = "EQUAL", "Equal distribution"
        MANUAL = "MANUAL", "Manual distribution"

    title = models.CharField(max_length=255)
    category = models.ForeignKey(ServiceExpenseCategory, on_delete=models.PROTECT, related_name="expenses")
    description = models.TextField(blank=True)
    amount = models.DecimalField(max_digits=15, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    currency = models.CharField(max_length=3, choices=Project.CURRENCY_CHOICES, default="AFN")
    expense_date = models.DateField(db_index=True)
    reference_number = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)
    allocation_scope = models.CharField(max_length=25, choices=Scope.choices, default=Scope.COMPANY)
    allocation_method = models.CharField(max_length=6, choices=Method.choices, default=Method.EQUAL)
    fully_allocated = models.BooleanField(default=False)
    # Selection intent is retained separately from the immutable-at-creation expansion.
    selected_projects = models.ManyToManyField(Project, blank=True, related_name="service_expense_selections")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="created_service_expenses")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="cancelled_service_expenses")
    cancellation_reason = models.TextField(blank=True)

    class Meta:
        ordering = ["-expense_date", "-pk"]
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="svc_expense_positive")]

    def __str__(self):
        return self.title

    @property
    def total_paid(self):
        return sum((p.amount for p in self.payments.all() if p.reversed_at is None), ZERO)

    @property
    def remaining_amount(self):
        return self.amount - self.total_paid

    @property
    def allocated_amount(self):
        return sum((row.amount for row in self.allocations.all()), ZERO)

    @property
    def unallocated_amount(self):
        return self.amount - self.allocated_amount

    @property
    def payment_status(self):
        paid = self.total_paid
        return "PAID" if paid >= self.amount else "PARTIAL" if paid > ZERO else "UNPAID"


class ServiceExpenseAllocation(models.Model):
    expense = models.ForeignKey(ServiceExpense, on_delete=models.PROTECT, related_name="allocations")
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.PROTECT, related_name="service_expense_allocations")
    apartment = models.ForeignKey("project.Apartment", null=True, blank=True, on_delete=models.PROTECT, related_name="service_expense_allocations")
    amount = models.DecimalField(max_digits=15, decimal_places=2, validators=[MinValueValidator(ZERO)])

    class Meta:
        ordering = ["pk"]
        constraints = [
            models.CheckConstraint(condition=(models.Q(project__isnull=False, apartment__isnull=True) | models.Q(project__isnull=True, apartment__isnull=False)), name="svc_allocation_one_target"),
            models.CheckConstraint(condition=models.Q(amount__gte=0), name="svc_allocation_nonnegative"),
            models.UniqueConstraint(fields=["expense", "project"], condition=models.Q(project__isnull=False), name="svc_unique_project_target"),
            models.UniqueConstraint(fields=["expense", "apartment"], condition=models.Q(apartment__isnull=False), name="svc_unique_apartment_target"),
        ]


class ServiceExpensePayment(models.Model):
    expense = models.ForeignKey(ServiceExpense, on_delete=models.PROTECT, related_name="payments")
    receipt_number = models.CharField(max_length=100, unique=True, default=expense_receipt, editable=False)
    amount = models.DecimalField(max_digits=15, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    currency = models.CharField(max_length=3, choices=Project.CURRENCY_CHOICES, default="AFN")
    payment_date = models.DateField(db_index=True)
    payment_method = models.CharField(max_length=20, choices=ApartmentPayment.Method.choices)
    reference_number = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)
    idempotency_key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="recorded_service_expense_payments")
    created_at = models.DateTimeField(auto_now_add=True)
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="reversed_service_expense_payments")
    reversal_reason = models.TextField(blank=True)

    class Meta:
        ordering = ["payment_date", "pk"]
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="svc_exp_payment_positive")]


class ServiceExpenseAttachment(models.Model):
    expense = models.ForeignKey(ServiceExpense, on_delete=models.PROTECT, related_name="attachments")
    file = models.FileField(upload_to="service_expense_receipts/%Y/%m/", validators=[validate_file_extension, validate_file_size])
    name = models.CharField(max_length=255)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
