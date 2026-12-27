# Python 主成分分析与二维可视化

在 DAWN 的「设置 → 内核」选择 Python。在解压目录打开终端，用同一个解释器安装依赖。

```sh
python -m pip install -r requirements.txt
```

把解压目录作为项目打开。在「文件」中打开 pca.py，点「编辑脚本」，取消选区后点「运行」。用「导出图片」保存结果。也可以在有图形界面的终端运行 `python pca.py`。

数据来自 scikit-learn 自带的 [Wine 数据集](https://scikit-learn.org/stable/modules/generated/sklearn.datasets.load_wine.html)。脚本先标准化 178 个样本的 13 个化学指标，再用 [PCA](https://scikit-learn.org/stable/modules/generated/sklearn.decomposition.PCA.html) 提取两个主成分。原有类别只在降维后用于分组绘图和统计。安装依赖后，运行脚本不需要联网或模型 API。

每个类别都有一个同色的 95% 数据椭圆。运行 `print(coverage)` 核对各组在椭圆内的点数和总数，依次为 57/59、66/71、46/48。运行 `print(top_features)` 查看与每个主成分得分相关性最强的三项指标。修改 `add_ellipse` 的 `level` 参数可调整参考范围。

在 Python 3.11、scikit-learn 1.9.1 和 Matplotlib 3.11.2 下，前两个主成分合计解释 55.41% 的标准化数据方差。主成分轴方向整体翻转时，各样本的相对距离不变。
