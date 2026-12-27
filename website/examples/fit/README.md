# R 线性拟合与公式标注

在 DAWN 的「设置 → 内核」选择 R。编辑器用到 IRkernel，绘图用到 ggplot2。如果尚未安装，请在同一 R 环境中运行以下命令。

```r
install.packages(c("IRkernel", "ggplot2"))
```

把解压后的文件夹作为项目打开。从「文件」打开 fit.R，点「编辑脚本」，取消选区后点「运行」。用「导出图片」保存结果。也可以在空目录用 `Rscript --vanilla fit.R` 运行，默认 PDF 设备会写入 Rplots.pdf，请留意同名文件。

数据来自 R 自带的 [trees](https://stat.ethz.ch/R-manual/R-devel/library/datasets/html/trees.html)。31 株黑樱桃树的 Girth 列记录直径，单位是英寸。脚本把直径换算为厘米、材积换算为立方米，拟合一元线性回归。公式、R²、拟合线和均值的 95% 置信带均由同一个模型生成。

在 R 4.6.1 和 ggplot2 4.0.3 下，图中显示 y = 0.0565x − 1.046，R² = 0.9353。只在样本直径范围内解释拟合结果。用未舍入的模型估计，直径为 35 cm 时平均材积约为 0.931 m³。

在同一内核运行 `print(residual_plot)` 查看残差图，`print(largest)` 列出标准化残差绝对值最大的三株树。用 `rbind(mean35, tree35)` 对比平均材积的置信区间与单株材积的预测区间。
