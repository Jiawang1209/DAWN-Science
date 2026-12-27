# 两组样地的生物量

两个 CSV 是教学用的模拟数据。每行一条样方记录，biomass 的单位为 g/m²。NA 表示缺测。这里只比较样本均值。

Grassland-biomass.pdf 是用同一组数据制作的教学简报。可在阅读练习中核对方法和图 1，分析时请将简报与输入表分开放置。

## 让 DAWN 分析

把 plots-a.csv 和 plots-b.csv 单独复制到一个新的项目文件夹。让 Python 处理 A 组，R 处理 B 组，分别报告有效数、缺失数和均值。要求保存脚本和两份 CSV。再和 reference 下的参考结果核对。

## 自己复算

在本文件夹下运行 `python3 mean.py` 和 `Rscript --vanilla mean.R`，只需 Python 3 和 R 的标准安装。Windows 上可用 `py -3 mean.py`。脚本会创建 results 目录，重新运行会覆盖 results/a.csv 和 results/b.csv。原始输入和 reference 下的两份文件保持不变。

A 组有效 2 条，缺失 1 条，均值 15 g/m²。B 组有效 4 条，缺失 1 条，均值 21 g/m²。两组的样本均值相差 6 g/m²。

若要直观看到分母的影响，可在装有 Matplotlib 3.6 或更高版本的环境中运行 `python3 compare.py`。绿色柱使用有效样方，橙色柱演示把缺测当零的结果。在 DAWN 编辑器中运行还需安装 `ipykernel`。
