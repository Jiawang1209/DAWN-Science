# 用 R 和 Python 复核样地生物量

两份样地调查表中各有一条缺测记录。如果有人把 A 组的平均生物量写成 10 g/m²，你会从哪里查起？

[获取练习包](../examples/biomass/) · [查看 A 组数据](../examples/biomass/plots-a.csv) · [查看 B 组数据](../examples/biomass/plots-b.csv)

## 明确统计口径

每行代表一个样方，`biomass` 的单位为 g/m²。这里的 NA 代表未测量。测量值为零的样方仍应参与计算。本例使用模拟数据，目标是核对样本均值。

| 组别 | 原始观测值 | 有效数 | 缺失数 |
| --- | --- | --- | --- |
| A | 10、20、NA | 2 | 1 |
| B | 12、14、NA、28、30 | 4 | 1 |

## 把任务交给 DAWN

按[快速开始](start.md)打开只含两个 CSV 的文件夹。将下方任务发到普通会话。在支持隔离执行的 macOS 上，也可把它作为[四角色协作](team.md)的目标。

```text
分别核对两组样地的平均生物量，单位为 g/m²。
A 组用 Python 读取 plots-a.csv，B 组用 R 读取 plots-b.csv。
两份数据都使用 biomass 列。跳过 NA，保留真实零值，用有效样方数作分母。
分别报告有效数、缺失数和有效观测均值。不要改动输入文件。
把脚本保存为 mean.py 和 mean.R，结果写入 results/a.csv 和 results/b.csv。
复核时核对分母及单位，并附上手算过程。只报告样本均值。
```

检查脚本中读取的文件、缺失值处理和输出位置。对于会话里的代码块，点「在旁边编辑」就能查看并修改草稿。确认后运行。看到代码时，还要检查是否有成功运行的记录。

## 对照预期结果

| 组别 | 计算 | 均值 |
| --- | --- | --- |
| A | (10 + 20) ÷ 2 | **15 g/m²** |
| B | (12 + 14 + 28 + 30) ÷ 4 | **21 g/m²** |

A 组如果等于 10，检查脚本是否把总行数 3 当作分母，或把 NA 填成了 0。两种处理都会给出 10，单凭结果无法判断错在哪一步。

B 组的样本均值比 A 组高 6 g/m²。题目没有提供抽样设计或处理信息，不能据此断定差异显著或解释其原因。

## 独立复算

在解压得到的练习包目录打开终端，使用 Python 3 和 R 分别运行下列命令。只依赖标准安装。Windows 可把第一条命令换成 `py -3 mean.py`。

```bash
python3 mean.py
Rscript --vanilla mean.R
```

脚本会在练习包中写入 `results/a.csv` 和 `results/b.csv`。重复执行会更新这两个文件。将它们与 DAWN 项目中的两张结果表按组别、有效数、缺失数、均值逐项比较。

[Python 参考脚本](../examples/biomass/mean.py) · [R 参考脚本](../examples/biomass/mean.R) · [A 组参考表](../examples/biomass/reference/a.csv) · [B 组参考表](../examples/biomass/reference/b.csv)

确认两份结果后，按[整理交付](results.md)保存核对过的版本。
