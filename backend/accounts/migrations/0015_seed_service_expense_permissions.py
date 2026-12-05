from django.db import migrations

PERMISSIONS = [["service_expenses.view","View Service Expenses"],
    ["service_expenses.create","Create Service Expenses"],
    ["service_expenses.update","Edit Service Expenses"],
    ["service_expenses.cancel","Cancel Service Expenses"],
    ["service_expense_payments.record","Record Service Expense Payments"],
    ["service_expense_payments.reverse","Reverse Service Expense Payments"],
    ["service_expense_categories.manage","Manage Service Expense Categories"],
    ["service_expense_reports.view","View Service Expense Reports"],
    ["service_expense_reports.export","Export Service Expense Reports"]]


def seed(apps, schema_editor):
    Permission = apps.get_model("accounts", "Permission")
    RolePermission = apps.get_model("accounts", "RolePermission")
    for code, name in PERMISSIONS:
        permission, _ = Permission.objects.update_or_create(code=code, defaults={"name": name, "module": "Service Expenses"})
        RolePermission.objects.get_or_create(role="admin", permission=permission)
        if code != "service_expense_categories.manage":
            RolePermission.objects.get_or_create(role="manager", permission=permission)


def reverse(apps, schema_editor):
    apps.get_model("accounts", "Permission").objects.filter(code__in=[code for code, _ in PERMISSIONS]).delete()


class Migration(migrations.Migration):
    dependencies = [("accounts", "0014_seed_apartment_services_permissions")]
    operations = [migrations.RunPython(seed, reverse)]
