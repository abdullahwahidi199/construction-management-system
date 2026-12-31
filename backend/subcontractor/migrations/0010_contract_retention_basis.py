from decimal import Decimal

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("subcontractor", "0009_alter_contract_end_date"),
    ]

    operations = [
        migrations.AddField(
            model_name="contract",
            name="retention_basis",
            field=models.CharField(
                choices=[("contract_value", "Contract Value"), ("invoice_total", "Invoice Total")],
                db_default="contract_value",
                default="contract_value",
                max_length=20,
            ),
        ),
        # The stored contract-value calculation keeps its existing database column.
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.RenameField(
                    model_name="contract",
                    old_name="retention_amount",
                    new_name="contract_value_retention_amount",
                ),
                migrations.AlterField(
                    model_name="contract",
                    name="contract_value_retention_amount",
                    field=models.DecimalField(
                        db_column="retention_amount",
                        decimal_places=2,
                        default=Decimal("0.00"),
                        editable=False,
                        max_digits=15,
                    ),
                ),
            ],
        ),
    ]
