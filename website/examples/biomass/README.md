# 两组样地的生物量

两个 CSV 是教学用的模拟数据。每行一条样方记录，biomass 的单位为 g/m²。NA 表示缺测。这里只比较样本均值。

Grassland-biomass.pdf 是用同一组数据制作的教学简报。建议保留完整的解压目录用于精读与绘图，再单独复制两个 CSV 做独立分析。

## 在 DAWN 里核对图 1

1. 首页打开「文献模式」，导入 Grassland-biomass.pdf。点击「深度解析」，在第 1 页核对抽样方法和图注。想练习分组与跨篇提问，可以再导入 reading-list.bib。里面的 11 条题录和摘要均为虚构教学材料，不可引用。
2. 在本机项目中打开整个练习文件夹，用 IDE 运行 compare.py，检查两种分母的效果。右键 PDF →「在文献坞精读」，框选图 1，点「在 IDE 旁看」→「对照当前脚本」→「参考文献改图」。核对草稿后再发送。
3. 也可以直接运行 figure1.py。它只读取两个 CSV，绘制 6 个实测样方和两条均值线。脚本不改写数据，运行无需模型。

## 让 DAWN 分析

把 plots-a.csv 和 plots-b.csv 单独复制到一个新的项目文件夹。让 Python 处理 A 组，R 处理 B 组，分别报告有效数、缺失数和均值。要求保存脚本和两份 CSV。再和 reference 下的参考结果核对。

## 自己复算

在本文件夹下运行 `python3 mean.py` 和 `Rscript --vanilla mean.R`，只需 Python 3 和 R 的标准安装。Windows 上可用 `py -3 mean.py`。脚本会创建 results 目录，重新运行会覆盖 results/a.csv 和 results/b.csv。原始输入和 reference 下的两份文件保持不变。

A 组有效 2 条，缺失 1 条，均值 15 g/m²。B 组有效 4 条，缺失 1 条，均值 21 g/m²。两组的样本均值相差 6 g/m²。

若要直观看到分母的影响，可在装有 Matplotlib 3.6 或更高版本的环境中运行 `python3 compare.py`。绿色柱使用有效样方，橙色柱演示把缺测当零的结果。在 DAWN 编辑器中运行还需安装 `ipykernel`。
