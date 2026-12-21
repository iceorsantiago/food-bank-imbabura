"""Generates a small simulated dataset of recovered-food records.

Not real Fundacion data - built to unblock pipeline design (ingestion,
grouping by donor, report generation) before a real sample is available.
"""
import csv
import random
from datetime import date, timedelta

random.seed(42)

DONORS = ["Supermaxi Ibarra", "AgroImbabura", "Panificadora San Luis", "Mercado Amazonas"]
BENEFICIARIES = ["Comedor Comunitario Sur", "Fundacion Ninos del Lago", "Albergue Esperanza"]
CATEGORIES = ["Frutas", "Verduras", "Panaderia", "Lacteos", "Granos"]
STATUSES = ["Distribuido", "Almacenado", "Descartado"]

START_DATE = date(2026, 1, 5)
NUM_RECORDS = 40

rows = []
for i in range(1, NUM_RECORDS + 1):
    recovery_date = START_DATE + timedelta(days=random.randint(0, 75))
    quantity_kg = round(random.uniform(15, 200), 1)
    status = random.choices(STATUSES, weights=[0.75, 0.15, 0.10])[0]
    distributed_kg = round(quantity_kg * random.uniform(0.7, 1.0), 1) if status == "Distribuido" else 0.0

    rows.append({
        "record_id": f"R{i:03d}",
        "recovery_batch_id": f"B{((i - 1) // 3) + 1:03d}",
        "recovery_date": recovery_date.isoformat(),
        "donor_name": random.choice(DONORS),
        "food_category": random.choice(CATEGORIES),
        "quantity_kg": quantity_kg,
        "beneficiary_org": random.choice(BENEFICIARIES) if status == "Distribuido" else "",
        "distributed_kg": distributed_kg,
        "status": status,
    })

rows.sort(key=lambda r: r["recovery_date"])

output_path = "recovered_food_simulated.csv"
with open(output_path, "w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    writer.writeheader()
    writer.writerows(rows)

print(f"Wrote {len(rows)} records to {output_path}")
