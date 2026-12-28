# 对照简报图 1，画出每个实测样方和样地均值

import csv
from statistics import mean

import matplotlib.pyplot as plt


def observations(site):
    filename = f"plots-{site.lower()}.csv"
    with open(filename, encoding="utf-8-sig", newline="") as source:
        raw = [row["biomass"].strip() for row in csv.DictReader(source)]
    # 缺测不参与均值，实测为 0 的样方仍然参与。
    values = [float(v) for v in raw if v not in ("", "NA")]
    if not values:
        raise ValueError(f"{site} 组没有有效值")
    return values


fig, ax = plt.subplots(figsize=(6, 4), layout="constrained")
labels = []
for x, site in enumerate(["A", "B"]):
    values = observations(site)
    n = len(values)
    avg = mean(values)
    print(f"Site {site}   n = {n}   mean = {avg:g} g/m²")
    labels.append(f"Site {site} (n = {n})")
    # 横向错开各点，只用于区分位置，不改变观测值。
    color = ["#106f60", "#203548"][x]
    xs = [x + 0.08 * (i - (n - 1) / 2) for i in range(n)]
    ax.scatter(xs, values, s=64, color=color, zorder=3)
    ax.hlines(avg, x - 0.2, x + 0.2, color=color, linewidth=2)

ax.set_xticks([0, 1], labels)
ax.set_xlim(-0.55, 1.55)
ax.set_ylim(bottom=0)
ax.set_yticks([0, 10, 20, 30])
ax.set_ylabel("Biomass (g/m²)")
ax.set_title("Observed biomass by site", loc="left", pad=12)
ax.spines[["top", "right"]].set_visible(False)
ax.set_axisbelow(True)
ax.grid(axis="y", alpha=0.2)
plt.show()
