# 用 PCA 展示三类葡萄酒样本
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_rgba
from matplotlib.patches import Ellipse
from scipy.stats import chi2
from sklearn.datasets import load_wine
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

# 1. 检查输入，标准化每一列
wine = load_wine()
if not np.isfinite(wine.data).all():
    raise ValueError("请先处理缺失值或无穷值")
X = StandardScaler().fit_transform(wine.data)

# 2. 无监督降维，拟合时只使用化学指标
pca = PCA(n_components=2, svd_solver="full")
points = pca.fit_transform(X)
pc1, pc2 = pca.explained_variance_ratio_
print(f"{len(X)} 个样本    {X.shape[1]} 维 → 2 维"
      f"    累计解释方差 {pc1 + pc2:.2%}")

# 3. 查看主成分与各项标准化指标的相关系数
names = wine.feature_names
loadings = np.corrcoef(X.T, points.T)[:-2, -2:]
top_features = {}
for i, axis in enumerate(["PC1", "PC2"]):
    top = np.argsort(-np.abs(loadings[:, i]))[:3]
    top_features[axis] = [
        (names[j], round(float(loadings[j, i]), 3)) for j in top
    ]


# 4. 用组内样本协方差绘制 95% 数据椭圆
def add_ellipse(ax, rows, color, level=0.95):
    if len(rows) < 3 or not 0 < level < 1:
        raise ValueError("每组至少需要三个点，概率须在 0 和 1 之间")
    center = rows.mean(axis=0)
    cov = np.cov(rows, rowvar=False)
    values, vectors = np.linalg.eigh(cov)
    if values[0] <= 0:
        raise ValueError("组内点共线，无法计算二维椭圆")

    # eigh 按升序返回特征值，最后一列是长轴方向
    major = vectors[:, -1]
    angle = np.degrees(np.arctan2(major[1], major[0]))
    cutoff = chi2.ppf(level, df=2)
    width, height = 2 * np.sqrt(cutoff * values[::-1])
    ellipse = Ellipse(
        center, width, height, angle=angle,
        facecolor=to_rgba(color, 0.10),
        edgecolor=to_rgba(color, 0.82), linewidth=1.4,
    )
    ax.add_patch(ellipse)

    # 核对范围内有多少样本，使用同一个椭圆阈值
    delta = rows - center
    distance2 = ((delta @ vectors) ** 2 / values).sum(axis=1)
    return int(np.count_nonzero(distance2 <= cutoff))


# 5. 降维后按已有类别分组，逐组绘制椭圆与样本
fig, ax = plt.subplots(figsize=(6, 4.2), layout="constrained")
fig.get_layout_engine().set(w_pad=0.16, h_pad=0.16)
styles = [("#177565", "o"), ("#D78532", "^"), ("#5476BC", "s")]
coverage = {}
for group, (color, marker) in enumerate(styles):
    rows = points[wine.target == group]
    label = f"Class {group + 1}"
    inside = add_ellipse(ax, rows, color)
    coverage[label] = (inside, len(rows))
    ax.scatter(rows[:, 0], rows[:, 1], s=39, marker=marker,
               color=color, alpha=0.90, edgecolors="white",
               linewidths=0.55, label=label, zorder=3)

# 6. 标出每条轴的解释方差比例
ax.set_xlabel(f"PC1 ({pc1:.1%})")
ax.set_ylabel(f"PC2 ({pc2:.1%})")
ax.set_title("Wine samples", loc="left", pad=14,
             fontsize=14, color="#163D38", fontweight="bold")
ax.legend(loc="lower right", bbox_to_anchor=(1, 1.01),
          ncol=3, frameon=False, columnspacing=1, handletextpad=0.2)
ax.set_axisbelow(True)
ax.grid(color="#E6EEEC")
ax.spines[:].set_visible(False)
ax.tick_params(length=0, pad=6, colors="#465A59")
plt.show()
