# 比较两组样地的平均生物量
import csv
import matplotlib.pyplot as plt

# 跳过缺测，保留实测零值
valid, filled = [], []
for group in ["A", "B"]:
    path = f"plots-{group.lower()}.csv"
    with open(path, encoding="utf-8-sig") as f:
        rows = csv.DictReader(f)
        raw = [r["biomass"].strip() for r in rows]
    values = [float(x) for x in raw if x not in ("", "NA")]
    if not values:
        raise ValueError(f"{group} 组没有有效值")
    valid.append(sum(values) / len(values))
    filled.append(sum(values) / len(raw))
    count = f"{len(values)}/{len(raw)}"
    print(f"{group} 组  有效 {count}  均值 {valid[-1]:g} g/m²")

# 对照两种分母，橙色柱仅演示误把缺测当零的影响
fig, ax = plt.subplots(figsize=(6, 4))
for x, data, color, label in [
    ([-0.18, 0.82], valid, "#177565", "Valid plots"),
    ([0.18, 1.18], filled, "#D89452", "NA as zero"),
]:
    bars = ax.bar(x, data, 0.34, color=color, label=label)
    ax.bar_label(bars, padding=4)

ax.set_xticks([0, 1], ["Group A", "Group B"])
ax.set_ylabel("Mean biomass (g/m²)")
ax.margins(y=0.35)
ax.spines[["top", "right"]].set_visible(False)
ax.set_axisbelow(True)
ax.grid(axis="y", alpha=0.2)
ax.legend(frameon=False, ncol=2, loc="upper left")
plt.show()
