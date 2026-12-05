from django.db import migrations

CATEGORIES = [
    "Security / Guards Salary", "Cleaning Staff Salary", "Electricity", "Water",
    "Elevator Maintenance", "General Maintenance", "Repairs", "Gardening", "Other",
]


def seed(apps, schema_editor):
    Category = apps.get_model("apartment_services", "ServiceExpenseCategory")
    for name in CATEGORIES:
        Category.objects.get_or_create(name=name)


class Migration(migrations.Migration):
    dependencies = [("apartment_services", "0002_serviceexpensecategory_serviceexpense_and_more")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
