"""在示例文件夹中运行。本例中的生物量单位为 g/m²。"""
import csv
from pathlib import Path
from statistics import mean

with Path("plots-a.csv").open(encoding="utf-8-sig", newline="") as f:
    rows = [row["biomass"].strip() for row in csv.DictReader(f)]
values = [float(v) for v in rows if v not in {"", "NA"}]
if not values:
    raise ValueError("A 组没有有效值")
Path("results").mkdir(exist_ok=True)
with Path("results/a.csv").open("w", encoding="utf-8", newline="") as f:
    output = csv.writer(f, lineterminator="\n")
    output.writerow(["group", "n_valid", "n_missing", "mean_g_m2"])
    output.writerow(["A", len(values), len(rows) - len(values), mean(values)])
