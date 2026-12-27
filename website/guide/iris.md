# 用 Python 筛选 15 个分类模型

测量花萼和花瓣的长度、宽度，能识别一朵鸢尾花属于哪一种吗？在 DAWN 的 Python 编辑器中，用相同的五折交叉验证比较 15 个机器学习模型，选出一个，再用预留的 30 朵花检验它。

[下载 Python 练习包](../examples/iris/) · [查看 select_model.py](../examples/iris/select_model.py) · [查看依赖](../examples/iris/requirements.txt)

![DAWN 的 Python 编辑器和 15 个分类模型的五折准确率排名，LDA 排在首位](../assets/python-ml.png)

*右侧是候选模型和验证代码，左侧是本地 Python 内核的输出。圆点代表五折平均准确率，横线连接最低分和最高分，绿色标记入选模型。*

## 运行建模脚本

1. 解压练习包，将解压后的文件夹作为项目打开。在「设置 → 内核」中选择 Python。
2. 使用选定的 Python 环境，在解压目录的终端运行下方安装命令。本例用 Python 3.11、scikit-learn 1.9.1 和 Matplotlib 3.11.2 验证。脚本使用 scikit-learn 自带的 Iris 数据，安装好依赖后可离线计算。
3. 在会话右侧的「文件」中打开 `select_model.py`，在预览中点「编辑脚本」。检查代码后取消选区，点右上角「运行」。会话中会出现排名图和入选模型的测试准确率。需要保存图时点「导出图片」。

```sh
python -m pip install -r requirements.txt
```

若提示找不到 `sklearn`，在终端运行 `python -c "import sys; print(sys.executable)"`，确认路径和「设置 → 内核」中选定的解释器相同。

## 让 15 个模型答同一套题

数据中有三个物种，每种 50 朵。脚本固定随机种子为 42，按物种分层抽样。每种留出 10 朵作为测试集，另 40 朵用于训练和筛选。

| 模型类型 | 图中名称 |
| --- | --- |
| 线性分类 | Logistic、Ridge |
| 判别分析 | LDA、QDA |
| 概率与距离分类 | Gaussian NB、Centroid、KNN |
| 支持向量机 | Linear SVM、RBF SVM |
| 决策树与集成学习 | Tree、Random forest、Extra trees、AdaBoost、Gradient boost |
| 多层感知机 | MLP |

**筛选只使用 120 个训练样本。** 每个模型轮流用 96 个样本拟合、24 个样本验证。五轮结束，每朵花都恰好参加过一次验证。所有模型使用相同的分组，便于直接比较。

```python
cv = ms.StratifiedKFold(5, shuffle=True, random_state=seed)
scores = {}
for name, model in models.items():
    pipe = make_pipeline(StandardScaler(), model)
    scores[name] = ms.cross_val_score(
        pipe, X_train, y_train, cv=cv, scoring="accuracy"
    ) * 100
```

将标准化和分类器放在同一个 `Pipeline` 中，每折只用该折的 96 个拟合样本估计均值和尺度。这样，验证样本的测量值就不会提前影响标准化参数。

## 第一名领先多少

脚本按五折平均准确率从高到低排序。均值相同，优先选择折间标准差较小的模型。两者都相同时，按脚本中模型的定义顺序排列。下面是本次运行的前五名。

| 排名 | 模型 | 验证判对数 | 平均准确率 | 折间标准差（百分点） |
| ---: | --- | ---: | ---: | ---: |
| 1 | 线性判别分析 LDA | 117/120 | 97.5% | 3.33 |
| 2 | 径向基核支持向量机 RBF SVM | 116/120 | 96.7% | 1.67 |
| 3 | 二次判别分析 QDA | 116/120 | 96.7% | 3.12 |
| 4 | 逻辑回归 Logistic | 115/120 | 95.8% | 2.64 |
| 5 | K 近邻 KNN | 115/120 | 95.8% | 2.64 |

LDA 比第二名多判对了 **1 朵**。RBF SVM 和 QDA 同分，前者的五折分数波动较小，所以排在前面。图中的横线表示五折范围，表中的标准差按五个分数计算，二者都描述这次划分中的波动。

想在表格里复查全部 15 个模型，可以在脚本运行后把下面的代码加到末尾，选中这段并点「运行选区」。它在当前工作目录新建 `iris-cv.csv`，各项准确率以百分数记录。若已有同名文件，请改用新文件名。

```python
import csv

with open("iris-cv.csv", "x", encoding="utf-8-sig", newline="") as out:
    writer = csv.writer(out)
    writer.writerow(["模型", "均值", "标准差", "折1", "折2", "折3", "折4", "折5"])
    for name in rank:
        fold = scores[name]
        values = [fold.mean(), fold.std(), *fold]
        writer.writerow([name, *[round(x, 4) for x in values]])
```

## 用留出的 30 朵花检验

选定 LDA 后，脚本用全部 120 个训练样本重新拟合标准化步骤和分类器。只有这个入选模型会对测试集评分。

```text
入选 LDA    五折均值 97.5%    测试准确率 100.0%
```

这次测试的 30 朵花全部判对。测试集很小，错 1 朵就会让准确率下降约 3.3 个百分点。一次划分的满分不能保证换一批数据仍然满分，模型的排名也可能随样本划分或依赖版本变化。

## 找出验证时认错的花

保持内核运行，把下面的代码加到脚本末尾，选中这段后点「运行选区」。它用相同的五折划分重新生成 LDA 的验证预测。每一朵花都由训练时没见过它的模型预测。

```python
from sklearn.metrics import confusion_matrix

pred = ms.cross_val_predict(final, X_train, y_train, cv=cv)
print(load_iris().target_names)
print(confusion_matrix(y_train, pred))
```

行是真实种类，列是预测种类。对角线相加得到 40 + 38 + 39 = 117，正好能核对排名表的第一行。

| 真实种类 | setosa | versicolor | virginica |
| --- | ---: | ---: | ---: |
| setosa | 40 | 0 | 0 |
| versicolor | 0 | 38 | 2 |
| virginica | 0 | 1 | 39 |

三次误判都发生在 versicolor 和 virginica 之间。若要继续改变特征或调参，仍应在训练集内做验证。反复参考测试成绩来挑方案会让测试结果偏乐观。
