# 用 Python 做 PCA 降维和可视化

一份葡萄酒样本有 13 项化学指标，怎样把它画成平面上的一个点？用 scikit-learn 做主成分分析（PCA），把 178 个样本投影到二维，再给三个类别各画一个 95% 数据椭圆。

[下载 Python 练习包](../examples/pca/) · [查看 pca.py](../examples/pca/pca.py) · [查看依赖](../examples/pca/requirements.txt)

![在 DAWN 的 Python 编辑器中标准化指标，运行 PCA 并查看三类葡萄酒样本的二维投影](../assets/python-pca-ide.png)

## 在编辑器里运行

1. 解压练习包，把解压后的文件夹作为项目打开。在「设置 → 内核」选择 Python。
2. 在解压目录打开终端，用选定的解释器运行下方命令。样本来自 scikit-learn 自带的 Wine 数据集，装好依赖后可以离线运行。
3. 从「文件」打开 `pca.py`，点「编辑脚本」。取消选区后点「运行」。会话中会显示累计解释方差和二维散点图，点「导出图片」可保存结果。

```sh
python -m pip install -r requirements.txt
```

## 先标准化，再提取主成分

酒精含量、镁含量和色泽强度等指标的量纲、数值范围不同。直接比较原始方差，数值波动较大的指标容易主导投影。`StandardScaler` 先将每列减去均值，再除以该列的标准差。

```python
wine = load_wine()
X = StandardScaler().fit_transform(wine.data)

# 2. 无监督降维，拟合时只使用化学指标
pca = PCA(n_components=2, svd_solver="full")
points = pca.fit_transform(X)
pc1, pc2 = pca.explained_variance_ratio_
```

`X` 有 178 行、13 列。`points` 保留 178 行，每行变成两个坐标。第一个主成分沿着数据方差最大的方向，第二个主成分在与它垂直的方向中保留尽可能多的方差。

## 看懂二维投影

![葡萄酒样本的 PCA 得分图，三组点各有同色的 95% 数据椭圆](../assets/python-pca.png)

绿色圆点、橙色三角和蓝色方块分别表示三个已知类别。图中绿色与橙色样本在中间偏右的区域有重叠。拟合 PCA 时只使用了化学指标，`wine.target` 只在绘图时用于区分样本。

两个主成分合计解释了标准化数据 **55.41%** 的方差。这个比例描述投影保留的变异，不能用作分类准确率。平面上距离很近的样本，在其余主成分上仍可能相距很远。

## 为每个类别画一条椭圆

脚本中的 `add_ellipse()` 对每组二维坐标单独计算中心和样本协方差。两个特征向量给出椭圆轴的方向，特征值决定沿轴方向的离散程度。下面选取第一组，演示如何计算椭圆的宽、高和旋转角度。

```python
rows = points[wine.target == 0]
center = rows.mean(axis=0)
values, vectors = np.linalg.eigh(np.cov(rows, rowvar=False))
major = vectors[:, -1]
angle = np.degrees(np.arctan2(major[1], major[0]))
cutoff = chi2.ppf(0.95, df=2)
width, height = 2 * np.sqrt(cutoff * values[::-1])
print(center, width, height, angle)
```

这里的 95% 来自二维正态分布的参考范围。它描述组内样本的分布，不能用来判断组均值是否显著不同。有限样本中，椭圆内的实际比例会有偏差。运行下面的选区可以核对每一组。

```python
for group, (inside, total) in coverage.items():
    print(group, f"{inside}/{total}", f"{inside / total:.1%}")
```

| 类别 | 椭圆内样本 | 实际比例 |
| --- | ---: | ---: |
| Class 1 · 绿色圆点 | 57 / 59 | 96.6% |
| Class 2 · 橙色三角 | 66 / 71 | 93.0% |
| Class 3 · 蓝色方块 | 46 / 48 | 95.8% |

在绘图循环里把 `add_ellipse(ax, rows, color)` 改为 `add_ellipse(ax, rows, color, level=0.80)`，重新运行完整脚本。观察椭圆如何收缩，再检查每组落在椭圆内的点数。所有样本的二维坐标都应保持不变。

## 哪些指标与主成分相关

脚本用原始指标的标准化值与主成分得分的相关系数表示载荷，按绝对值列出各轴关联最强的三项指标。

```python
for axis, features in top_features.items():
    print(axis)
    for name, correlation in features:
        print(f"  {name:<30} {correlation:+.3f}")
```

本次运行中，PC1 与类黄酮含量的相关系数为 0.917，PC2 与色泽强度的相关系数为 0.837。主成分的正负方向可能整体翻转，比较时要结合图上的坐标方向。

## 要保留 90% 的方差，需要几维

保持 Python 内核运行。把下面的代码加到脚本末尾，选中后点「运行选区」。将目标设为 0.90，让 PCA 自动选出满足要求的主成分数。

```python
keep = PCA(n_components=0.90, svd_solver="full").fit(X)
print(keep.n_components_)
print(f"{keep.explained_variance_ratio_.sum():.2%}")
```

此时需要 **8 个主成分**，累计解释方差为 **92.02%**。可以保留二维图来观察样本分布，同时把八维结果用于后续分析。

如果下一步要评估分类器的预测效果，先划分训练集和测试集。把标准化、PCA 和分类器放进同一个流水线，每一折只在训练部分拟合。可参考[多模型筛选实例](iris.md)中的验证方法。
