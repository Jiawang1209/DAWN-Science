# 编辑和运行脚本

当分析需要交给同事复算时，把会话里的代码保存成脚本。你可以一边修改代码，一边在旁边的对话中检查每次运行的结果。

可以任选一个独立项目练习。[R 网络分析](network.md)用 ggNetView 画出微生物之间的关联。[Python 多模型筛选](iris.md)比较 15 个分类模型。下面的入门练习只需要两个小文件。

## 打开脚本并确认保存位置

在会话的 Python 或 R 代码块上点「在旁边编辑」，也可以从「文件」打开已有脚本，在预览中点「编辑脚本」。编辑器里修改的是草稿，原消息中的代码保留原样。新草稿可以在顶部文件名处填写保存路径，例如 `analysis/scripts/01_mean.py`。

对话顶部显示关联的脚本名时，普通提问也会带上最新草稿，包括未保存的内容。发送前检查有无密钥和敏感记录。只想继续讨论研究设计时，选择「工具 → 结束脚本联动」。

## 用 Python 检查均值的分母

先在「设置 → 内核」确认 Python 环境已安装 `ipykernel`。用编辑器运行 R 脚本时，对应的 R 环境需安装 `IRkernel`。

打开[样地练习](biomass.md)的项目，将下面的代码放入 Python 草稿，点「保存」。示例假定 `plots-a.csv` 在项目根目录，空白和 NA 都表示缺测。

```python
import csv
from statistics import mean

with open("plots-a.csv", encoding="utf-8-sig", newline="") as source:
    rows = list(csv.DictReader(source))

raw = [row["biomass"].strip() for row in rows]
values = [float(x) for x in raw if x not in ("", "NA")]
print("有效", len(values), "缺测", len(rows) - len(values))
print("均值", mean(values), "g/m²")
```

点右上角「运行」。在对话中查找本次执行结果，确认有效 2、缺测 1、均值 15 g/m²。要查零值是否保留，可以检查筛选条件，字符 `"0"` 不会被排除。

## 画出两种分母的差别

在安装了 Matplotlib 3.6 或更高版本的 Python 环境中，打开[样地练习包](../examples/biomass/)里的 [compare.py](../examples/biomass/compare.py)。将它和两个 CSV 放在项目根目录，运行整个脚本。

![Python 编辑器中的 compare.py 和两组样地的平均生物量对比图](../assets/python-ide.png)

*绿色柱只统计有测量值的样方。橙色柱把缺测计作零，A 组均值从 15 降到 10，B 组从 21 降到 16.8 g/m²。*

## 只修改需要调整的部分

- 想了解一行代码的含义，选中它，右键点「向 AI 提问」。
- 想在计算前检查有效样方数，把光标放在 `values` 赋值行，不选中文字，右键点「在此生成代码」。请它在没有有效值时给出明确提示。
- 想替换已有处理逻辑，选中相应行，右键点「局部改写」，写清要求后点「直接改写」。通过「AI 变更」检查差异，确认后再保存。

## 排查报错和旧结果

「运行选区」适合快速验证一段代码。若提示找不到 `rows`，从读取文件的部分开始运行。若提示缺少 `biomass` 列，先检查表头和分隔符。也可以在错误结果下点「AI 修复」，检查改动后重新运行。

将鼠标移到对话里的运行结果上，点「定位源代码」。草稿已改时，点「打开执行快照」核对当时运行的内容。完整快照过期后只能查看记录中的运行片段。交付前取消选区，保存并完整运行一次，检查结果与[独立复算](biomass.md)是否一致。
