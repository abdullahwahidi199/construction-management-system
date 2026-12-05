from datetime import date, datetime, timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch
import tempfile
import uuid

from django.db import IntegrityError, transaction
from django.test import override_settings
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APITestCase

from accounts.models import ApplicationSettings, ProjectAssignment
from common.test_helpers import create_admin, create_project, create_user
from project.models import Apartment, Building, Floor
from .models import ServiceCharge, ServicePayment
from .expense_models import (ServiceExpense, ServiceExpenseCategory, ServiceExpenseAllocation, ServiceExpensePayment)

BASE = "/api/services/expenses/"


class ServiceExpenseAPITests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = create_admin(username="expense-admin")
        config = ApplicationSettings.get_solo()
        config.set_calendar_settings({"default_calendar": "gregorian", "modules": {"services": "gregorian"}})
        config.save()
        cls.p1 = create_project(name="Tower A")
        cls.p2 = create_project(name="Tower B")
        cls.apartments = []
        for project in (cls.p1, cls.p2):
            building = Building.objects.create(project=project, name="Block")
            floor = Floor.objects.create(building=building, floor_number=1)
            for number in range(1, 3):
                cls.apartments.append(Apartment.objects.create(project=project, building=building, floor=floor, apartment_number=str(number)))
        cls.category = ServiceExpenseCategory.objects.get(name="Electricity")

    def setUp(self):
        self.client.force_authenticate(self.admin)

    def payload(self, **overrides):
        data = {"title": "Common lighting", "category": self.category.pk, "amount": "100.00",
                "currency": "AFN", "expense_date": "2026-10-01", "allocation_scope": "COMPANY"}
        data.update(overrides)
        return data

    def create(self, **overrides):
        response = self.client.post(BASE, self.payload(**overrides), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def payment(self, expense, amount="20.00", **overrides):
        data = {"amount": amount, "currency": "AFN", "payment_date": "2026-10-02",
                "payment_method": "CASH", "idempotency_key": str(uuid.uuid4())}
        data.update(overrides)
        return self.client.post(f"{BASE}{expense['id']}/payments/", data, format="json")

    def summary(self, **params):
        response = self.client.get(BASE + "summary/", params)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def collect(self, amount="150.00", currency="AFN", payment_date=date(2026, 10, 2)):
        charge = ServiceCharge.objects.create(apartment=self.apartments[0], period_start=date(2026, 10, 1),
            period_end=date(2026, 10, 31), amount=Decimal("500"), currency=currency)
        return ServicePayment.objects.create(charge=charge, amount=Decimal(amount), currency=currency,
            payment_date=payment_date, payment_method="CASH", recorded_by=self.admin)

    def test_create_company_expense_and_history(self):
        data = self.create()
        self.assertEqual(data["payment_status"], "UNPAID")
        self.assertEqual(data["unallocated_amount"], "100.00")
        history = self.client.get(f"{BASE}{data['id']}/history/").data
        self.assertEqual(history[0]["action"], "service_expense.create")
        self.assertEqual(history[0]["user"], self.admin.username)

    def test_all_projects_snapshot(self):
        data = self.create(allocation_scope="ALL_PROJECTS", fully_allocated=True)
        self.assertEqual(len(data["allocation_breakdown"]), 2)
        self.assertEqual({a["amount"] for a in data["allocation_breakdown"]}, {"50.00"})
        create_project(name="Future")
        response = self.client.patch(f"{BASE}{data['id']}/", {"notes": "Metadata only", "amount": "120.00"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["allocation_breakdown"]), 2)

    def test_one_project(self):
        data = self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk])
        self.assertEqual(data["allocation_breakdown"][0]["project"], self.p1.pk)
        self.assertEqual(data["allocation_breakdown"][0]["scope"], "PROJECT")

    def test_multiple_projects(self):
        data = self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk, self.p2.pk])
        self.assertEqual(data["allocated_amount"], "100.00")

    def test_one_apartment(self):
        data = self.create(allocation_scope="APARTMENTS", allocations=[{"apartment": self.apartments[0].pk}])
        self.assertEqual(data["allocation_breakdown"][0]["apartment"], self.apartments[0].pk)

    def test_apartments_across_projects(self):
        data = self.create(allocation_scope="APARTMENTS", allocations=[
            {"apartment": self.apartments[0].pk}, {"apartment": self.apartments[2].pk}])
        self.assertEqual({a["project_id"] for a in data["allocation_breakdown"]}, {self.p1.pk, self.p2.pk})

    def test_all_apartments(self):
        data = self.create(allocation_scope="ALL_APARTMENTS")
        self.assertEqual(len(data["allocation_breakdown"]), 4)

    def test_all_apartments_in_selected_projects(self):
        data = self.create(allocation_scope="PROJECT_APARTMENTS", project_ids=[self.p1.pk])
        self.assertEqual(len(data["allocation_breakdown"]), 2)
        self.assertTrue(all(a["scope"] == "APARTMENT" for a in data["allocation_breakdown"]))

    def test_custom_project_and_same_project_apartment_never_double_count(self):
        data = self.create(allocation_scope="CUSTOM", allocations=[
            {"project": self.p1.pk}, {"apartment": self.apartments[0].pk}])
        report = self.summary()
        self.assertEqual(report["totals"]["AFN"]["expenses"], Decimal("100"))
        project = report["by_project"][0]
        self.assertEqual(project["project_level"], Decimal("50"))
        self.assertEqual(project["apartment_level"], Decimal("50"))
        self.assertEqual(project["amount"], Decimal("100"))
        self.assertEqual(data["allocated_amount"], "100.00")

    def test_equal_distribution_exact_rounding(self):
        data = self.create(amount="0.10", allocation_scope="APARTMENTS", allocations=[
            {"apartment": a.pk} for a in self.apartments[:3]], fully_allocated=True)
        self.assertEqual([a["amount"] for a in data["allocation_breakdown"]], ["0.04", "0.03", "0.03"])
        self.assertEqual(data["unallocated_amount"], "0.00")

    def test_manual_and_partial_allocation(self):
        data = self.create(allocation_scope="CUSTOM", allocation_method="MANUAL",
            allocations=[{"project": self.p1.pk, "amount": "20.00"}, {"apartment": self.apartments[0].pk, "amount": "30.00"}])
        self.assertEqual(data["allocated_amount"], "50.00")
        self.assertEqual(data["unallocated_amount"], "50.00")

    def test_manual_full_allocation(self):
        data = self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk, self.p2.pk],
            allocation_method="MANUAL", fully_allocated=True,
            allocations=[{"project": self.p1.pk, "amount": "35"}, {"project": self.p2.pk, "amount": "65"}])
        self.assertEqual(data["allocated_amount"], "100.00")

    def test_invalid_totals_targets_and_precision_rollback(self):
        cases = [
            {"allocation_scope": "CUSTOM", "allocation_method": "MANUAL", "allocations": [{"project": self.p1.pk, "amount": "101"}]},
            {"allocation_scope": "CUSTOM", "allocation_method": "MANUAL", "fully_allocated": True, "allocations": [{"project": self.p1.pk, "amount": "99"}]},
            {"allocation_scope": "CUSTOM", "allocations": [{"project": self.p1.pk}, {"project": self.p1.pk}]},
            {"allocation_scope": "PROJECTS", "project_ids": [self.p1.pk, self.p1.pk]},
            {"allocation_scope": "CUSTOM", "allocations": [{"project": self.p1.pk, "amount": "-1"}]},
            {"allocation_scope": "CUSTOM", "allocations": [{"project": self.p1.pk, "apartment": self.apartments[0].pk}]},
            {"allocation_scope": "CUSTOM", "allocations": [{"apartment": 999999}]},
            {"allocation_scope": "PROJECTS"},
            {"fully_allocated": True},
            {"amount": "1.001"}, {"amount": "0"}, {"amount": "-5"},
        ]
        for values in cases:
            with self.subTest(values=values):
                response = self.client.post(BASE, self.payload(**values), format="json")
                self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(ServiceExpense.objects.count(), 0)

    def test_partial_full_payments_and_overpayment(self):
        expense = self.create()
        self.assertEqual(self.payment(expense, "20").status_code, 201)
        partial = self.client.get(f"{BASE}{expense['id']}/").data
        self.assertEqual(partial["payment_status"], "PARTIAL")
        self.assertEqual(partial["remaining_amount"], "80.00")
        self.assertEqual(self.payment(expense, "80").status_code, 201)
        full = self.client.get(f"{BASE}{expense['id']}/").data
        self.assertEqual(full["payment_status"], "PAID")
        self.assertEqual(full["remaining_amount"], "0.00")
        self.assertEqual(self.payment(expense, "0.01").status_code, 400)
        self.assertEqual(ServiceExpensePayment.objects.count(), 2)

    def test_payment_validation_and_currency_lock(self):
        expense = self.create()
        for values in ({"amount": "-1"}, {"amount": "0"}, {"currency": "USD"}, {"payment_method": "INVALID"}):
            response = self.payment(expense, **values)
            self.assertEqual(response.status_code, 400, response.data)
        self.payment(expense, "60")
        for values in ({"amount": "59"}, {"currency": "USD"}):
            response = self.client.patch(f"{BASE}{expense['id']}/", values, format="json")
            self.assertEqual(response.status_code, 400, response.data)

    def test_payment_idempotency_and_conflict(self):
        expense = self.create()
        key = str(uuid.uuid4())
        self.assertEqual(self.payment(expense, idempotency_key=key).status_code, 201)
        self.assertEqual(self.payment(expense, idempotency_key=key).status_code, 200)
        self.assertEqual(self.payment(expense, "21", idempotency_key=key).status_code, 400)
        self.assertEqual(ServiceExpensePayment.objects.count(), 1)

    def test_dashboard_cash_vs_allocations_and_currencies(self):
        self.collect()
        expense = self.create(allocation_scope="ALL_APARTMENTS")
        self.payment(expense, "60")
        self.create(amount="20", currency="USD")
        report = self.summary()
        self.assertEqual(report["totals"]["AFN"], {"collected": Decimal("150"), "expenses": Decimal("100"),
            "paid": Decimal("60"), "outstanding": Decimal("40"), "unallocated": Decimal("0"), "balance": Decimal("90")})
        self.assertEqual(report["totals"]["USD"]["expenses"], Decimal("20"))
        self.assertEqual(report["totals"]["USD"]["outstanding"], Decimal("20"))
        self.assertEqual(ServicePayment.objects.count(), 1)

    def test_transaction_dates_independent_of_expense_date(self):
        expense = self.create(expense_date="2026-09-01")
        self.payment(expense, "60", payment_date="2026-10-02")
        self.collect()
        data = self.summary(date_from="2026-10-01", date_to="2026-10-31")["totals"]["AFN"]
        self.assertEqual(data["expenses"], 0)
        self.assertEqual(data["paid"], Decimal("60"))
        self.assertEqual(data["balance"], Decimal("90"))

    def test_reverse_payment_and_cancel_preserve_history(self):
        expense = self.create()
        payment = self.payment(expense, "60").data
        self.assertEqual(self.client.post(f"{BASE}{expense['id']}/cancel/", {"reason": "Duplicate"}, format="json").status_code, 400)
        with patch("apartment_services.expense_views.timezone.now", return_value=datetime(2026, 11, 10, tzinfo=dt_timezone.utc)):
            response = self.client.post(f"{BASE}{expense['id']}/payments/{payment['id']}/reverse/", {"reason": "Refund received"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        october = self.summary(date_from="2026-10-01", date_to="2026-10-31")["totals"]["AFN"]
        november = self.summary(date_from="2026-11-01", date_to="2026-11-30")["totals"]["AFN"]
        self.assertEqual(october["paid"], Decimal("60"))
        self.assertEqual(october["outstanding"], Decimal("40"))
        self.assertEqual(november["paid"], Decimal("-60"))
        self.assertEqual(self.client.post(f"{BASE}{expense['id']}/cancel/", {"reason": "Duplicate"}, format="json").status_code, 200)
        self.assertEqual(ServiceExpense.objects.count(), 1)
        self.assertEqual(ServiceExpensePayment.objects.count(), 1)
        self.assertEqual(self.payment(expense).status_code, 400)
        self.assertEqual(self.client.patch(f"{BASE}{expense['id']}/", {"title": "Changed"}, format="json").status_code, 400)
        history = self.client.get(f"{BASE}{expense['id']}/history/").data
        self.assertEqual({h["action"] for h in history}, {"service_expense.create", "service_expense.payment", "service_expense.payment_reverse", "service_expense.cancel"})

    def test_cancellation_requires_reason_and_excluded_from_active_list(self):
        expense = self.create()
        self.assertEqual(self.client.post(f"{BASE}{expense['id']}/cancel/", {"reason": " "}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"{BASE}{expense['id']}/", {"reason": "Duplicate"}, format="json").status_code, 200)
        self.assertEqual(self.client.get(BASE).data["count"], 0)
        self.assertEqual(self.client.get(BASE, {"state": "cancelled"}).data["count"], 1)

    def test_edit_allocations_atomic_and_history(self):
        expense = self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk])
        url = f"{BASE}{expense['id']}/"
        invalid = self.client.patch(url, {"allocation_method": "MANUAL", "allocations": [{"project": self.p1.pk, "amount": "200"}]}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(self.client.get(url).data["allocation_breakdown"][0]["amount"], "100.00")
        response = self.client.patch(url, {"allocation_scope": "APARTMENTS", "project_ids": [], "allocations": [{"apartment": self.apartments[2].pk}]}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["allocation_breakdown"][0]["apartment"], self.apartments[2].pk)
        self.assertEqual(ServiceExpenseAllocation.objects.count(), 1)

    def test_project_reports_keep_project_costs_out_of_apartment_totals(self):
        self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk])
        self.create(allocation_scope="APARTMENTS", allocations=[{"apartment": self.apartments[0].pk}])
        report = self.summary(project=str(self.p1.pk))
        self.assertEqual(report["by_project"][0]["project_level"], Decimal("100"))
        self.assertEqual(report["by_project"][0]["apartment_level"], Decimal("100"))
        apartment = self.summary(apartment=str(self.apartments[0].pk))
        self.assertEqual(apartment["totals"]["AFN"]["expenses"], Decimal("100"))
        self.assertEqual(apartment["by_apartment"][0]["amount"], Decimal("100"))

    def test_permissions_and_assignment_scope(self):
        mixed = self.create(allocation_scope="ALL_PROJECTS")
        mine = self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk])
        user = create_user(username="scoped-expenses", role="expense_clerk", permissions=[
            "service_expenses.view", "service_expenses.create", "service_expense_reports.view"])
        ProjectAssignment.objects.create(user=user, project=self.p1)
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get(BASE).data["count"], 1)
        self.assertEqual(self.client.get(f"{BASE}{mixed['id']}/").status_code, 404)
        self.assertEqual(self.client.get(f"{BASE}{mine['id']}/").status_code, 200)
        response = self.client.post(BASE, self.payload(allocation_scope="PROJECTS", project_ids=[self.p2.pk]), format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.payment(mine).status_code, 403)
        self.assertEqual(self.client.patch(f"{BASE}{mine['id']}/", {"title": "Denied"}, format="json").status_code, 403)
        self.assertEqual(self.client.get(BASE + "export/").status_code, 403)
        self.assertEqual(len(self.client.get(BASE + "options/").data["projects"]), 1)
        self.assertEqual(self.client.post("/api/services/expense-categories/", {"name": "Denied"}, format="json").status_code, 403)

    def test_unauthenticated_access_denied(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(BASE).status_code, (401, 403))

    def test_category_management_and_deactivation(self):
        url = "/api/services/expense-categories/"
        created = self.client.post(url, {"name": "Generator fuel"}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(self.client.patch(f"{url}{created.data['id']}/", {"is_active": False}, format="json").status_code, 200)
        self.assertEqual(self.client.post(BASE, self.payload(category=created.data["id"]), format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"{url}{created.data['id']}/").status_code, 405)

    def test_filters_pagination_and_exports(self):
        self.create(title="Security", allocation_scope="PROJECTS", project_ids=[self.p1.pk])
        self.create(title="Water")
        response = self.client.get(BASE, {"search": "Security", "project": self.p1.pk, "payment_status": "UNPAID"})
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(self.client.get(BASE, {"page_size": 1}).data["count"], 2)
        self.assertIsNotNone(self.client.get(BASE, {"page_size": 1}).data["next"])
        for kind in ("csv", "xlsx"):
            response = self.client.get(BASE + "export/", {"export": kind})
            self.assertEqual(response.status_code, 200)
            self.assertIn(f"service-expenses.{kind}", response["Content-Disposition"])
        for params in ({"project": "bad"}, {"payment_status": "bad"}, {"date_from": "bad"},
                       {"date_from": "2026-11-02", "date_to": "2026-10-01"}, {"period": "bad"}):
            self.assertEqual(self.client.get(BASE, params).status_code, 400)

    def test_attachments_and_validation(self):
        expense = self.create()
        with tempfile.TemporaryDirectory() as directory, override_settings(MEDIA_ROOT=directory):
            receipt = SimpleUploadedFile("receipt.pdf", b"%PDF-1.4 test", content_type="application/pdf")
            response = self.client.post(f"{BASE}{expense['id']}/attachments/", {"file": receipt}, format="multipart")
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(response.data["name"], "receipt.pdf")
            bad = SimpleUploadedFile("bad.exe", b"not a receipt")
            self.assertEqual(self.client.post(f"{BASE}{expense['id']}/attachments/", {"file": bad}, format="multipart").status_code, 400)

    def test_database_allocation_constraints(self):
        expense = ServiceExpense.objects.get(pk=self.create()["id"])
        for values in ({"project": self.p1, "apartment": self.apartments[0], "amount": 1},
                       {"amount": 1}, {"project": self.p1, "amount": -1}):
            with self.assertRaises(IntegrityError), transaction.atomic():
                ServiceExpenseAllocation.objects.create(expense=expense, **values)
        ServiceExpenseAllocation.objects.create(expense=expense, project=self.p1, amount=1)
        with self.assertRaises(IntegrityError), transaction.atomic():
            ServiceExpenseAllocation.objects.create(expense=expense, project=self.p1, amount=1)

    def test_shamsi_expense_and_date_filter(self):
        config = ApplicationSettings.get_solo()
        config.set_calendar_settings({"default_calendar": "shamsi", "modules": {"services": "shamsi"}})
        config.save()
        expense = self.create(expense_date="1405-07-09")
        self.assertEqual(expense["expense_date"], "1405-07-09")
        self.assertEqual(ServiceExpense.objects.get(pk=expense["id"]).expense_date, date(2026, 10, 1))
        response = self.client.get(BASE, {"date_from": "1405-07-01", "date_to": "1405-07-30"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 1)

    def test_initial_payment_is_atomic_and_independent_of_allocation(self):
        initial = {"amount": "40.00", "currency": "AFN", "payment_date": "2026-10-02", "payment_method": "CASH"}
        expense = self.create(initial_payment=initial)
        self.assertEqual(expense["payment_status"], "PARTIAL")
        self.assertEqual(expense["total_paid"], "40.00")
        self.assertEqual(expense["unallocated_amount"], "100.00")
        before = ServiceExpense.objects.count()
        response = self.client.post(BASE, self.payload(initial_payment={**initial, "amount": "101"}), format="json")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(ServiceExpense.objects.count(), before)
        self.assertEqual(ServiceExpensePayment.objects.count(), 1)

    def test_initial_payment_requires_payment_permission(self):
        user = create_user(username="create-only", role="expense_creator", permissions=["projects.view", "service_expenses.create"])
        self.client.force_authenticate(user)
        response = self.client.post(BASE, self.payload(initial_payment={
            "amount": "10", "currency": "AFN", "payment_date": "2026-10-02", "payment_method": "CASH"}), format="json")
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(ServiceExpense.objects.count(), 0)

    def test_scope_transition_clears_old_project_selection(self):
        expense = self.create(allocation_scope="PROJECTS", project_ids=[self.p1.pk])
        response = self.client.patch(f"{BASE}{expense['id']}/", {
            "allocation_scope": "APARTMENTS", "allocations": [{"apartment": self.apartments[2].pk}]}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["selected_projects"], [])
        self.assertEqual(response.data["allocation_breakdown"][0]["apartment"], self.apartments[2].pk)

    def test_report_only_permissions_support_filters_without_expense_access(self):
        user = create_user(username="report-only", role="service_report_reader", permissions=["projects.view", "service_expense_reports.view"])
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get(BASE).status_code, 403)
        self.assertEqual(self.client.get(BASE + "options/").status_code, 200)
        self.assertEqual(self.client.get("/api/services/expense-categories/").status_code, 200)
        self.assertEqual(self.client.get(BASE + "summary/").status_code, 200)

    def test_today_uses_kabul_midnight_and_valid_presets(self):
        with patch("apartment_services.expense_reports.timezone.now", return_value=datetime(2026, 10, 1, 21, 0, tzinfo=dt_timezone.utc)):
            self.assertEqual(self.summary(period="today")["date_from"], "2026-10-02")
            self.assertEqual(self.summary(period="month")["date_from"], "2026-10-01")
            self.assertEqual(self.summary(period="year")["date_from"], "2026-01-01")
            self.assertEqual(self.summary(period="week")["date_from"], "2026-09-26")

    def test_create_permission_cannot_attach_to_another_users_expense(self):
        expense = self.create()
        user = create_user(username="receipt-clerk", role="receipt_clerk", permissions=[
            "projects.view", "service_expenses.view", "service_expenses.create"])
        self.client.force_authenticate(user)
        receipt = SimpleUploadedFile("receipt.pdf", b"%PDF test", content_type="application/pdf")
        response = self.client.post(f"{BASE}{expense['id']}/attachments/", {"file": receipt}, format="multipart")
        self.assertEqual(response.status_code, 403, response.data)
