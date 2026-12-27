# 用 R 和 ggNetView 分析微生物关联网络

在 18 个样本中，哪些微生物的相对丰度倾向于一起升降？用 ggNetView 构建关联网络，找出连接最多的节点，再提高相关阈值，看看还剩多少条边。

[下载 R 练习包](../examples/network/) · [查看 network.R](../examples/network/network.R) · [ggNetView 安装说明](https://github.com/Jiawang1209/ggNetView/tree/v0.3.0#installation)

![DAWN 的 R 编辑器中用 ggNetView 的 gephi 布局绘制微生物关联网络](../assets/r-network.png)

*本地 R 内核的运行结果。顶部显示节点数和边数，点的颜色区分模块，点越大，直接连接的邻居越多。*

## 在 R 编辑器里运行

1. 解压练习包，把解压后的文件夹作为项目打开。在「设置 → 内核」里选择 R。
2. 本例使用 R 4.6.1、ggNetView 0.3.0、igraph 2.3.3 和 ggplot2 4.0.3。编辑器还需要 IRkernel。若尚未安装，请在同一个 R 环境中按下方命令准备依赖。源码安装需要 C++ 编译工具，遇到依赖报错可查看上方的安装说明。
3. 在会话右侧的「文件」中打开 `network.R`，在预览中点「编辑脚本」。检查代码后取消选区，点右上角「运行」。数据随 ggNetView 提供，无需另外准备 CSV。

```r
install.packages(c("IRkernel", "remotes"))
remotes::install_github("Jiawang1209/ggNetView@v0.3.0", upgrade = "never")
```

## 从丰度表到一条边

`otu_rare_relative` 的 2,859 行对应不同的扩增子序列变体（ASV），18 列对应样本。先按平均相对丰度从高到低取前 150 个 ASV，再对每一对 ASV 的 18 个观测值计算 Spearman 秩相关。

```r
net <- build_graph_from_mat(
  mat = abundance, method = "cor",
  cor.method = "spearman", proc = "BH",
  r.threshold = 0.70, p.threshold = 0.05,
  module.method = "Fast_greedy",
  top_modules = 6, seed = 42
)
```

150 个 ASV 共有 11,175 对。脚本对这些检验做 Benjamini–Hochberg 校正。只有相关系数绝对值至少为 0.70 且校正后 P 值小于 0.05 的配对才连边。建图时会去掉没有连边的节点，所以图里只有 107 个点。

## 用 gephi 查看模块分布

运行脚本后，先看左图。图中使用 `layout = "gephi"` 和默认的 `layout_module = "random"`，固定随机种子为 42。六个最大的模块各用一种颜色，其他模块的节点合并显示为灰色。

| gephi | gephi + adjacent |
| --- | --- |
| ![gephi 默认模块排布，橙色模块在右侧](../assets/network-gephi.png) | ![adjacent 模块排布，橙色模块在左下方](../assets/network-adjacent.png) |

把 `layout_module = "random"` 改为 `layout_module = "adjacent"`，选中从 `p <- ggNetView(` 到 `print(p)` 的代码，点「运行选区」。右图采用这种相邻排布。橙色模块从右侧移到了左下方，两图仍是同样的 107 个节点和 268 条边。判断两个 ASV 是否相连要看连线，不能只看它们靠得多近。

## 核对节点和连线

点「导出图片」可保存网络图。浅灰色直线表示通过筛选的关联。想区分正负相关、核对节点排名，把下面两行加到脚本末尾，选中后点「运行选区」。

```r
table(igraph::E(net)$corr_direction)
head(sort(igraph::degree(net), decreasing = TRUE), 5)
```

- 268 条边中，218 条为正相关，50 条为负相关。
- `ASV_41` 的度数为 24，也就是它与另外 24 个 ASV 直接相连。

## 把阈值提高到 0.75

先保存当前图。只把 `r.threshold = 0.70` 改为 `r.threshold = 0.75`，其他条件保持不变。取消选区并重新运行整个脚本，再核对边的方向。

| 相关系数绝对值下限 | 节点 | 正相关边 | 负相关边 | 总边数 |
| --- | ---: | ---: | ---: | ---: |
| 0.70 | 107 | 218 | 50 | 268 |
| 0.75 | 75 | 122 | 20 | 142 |

阈值提高后，126 条边不再满足条件，32 个节点失去了全部连接。比较两张图时按 ASV 名称和边核对，重新布局会改变点的位置。

> 这张图描述相对丰度的统计关联。样本量、共同环境因素和相对丰度的总和约束都可能影响相关性。仅凭正负相关无法推断互利或竞争，也无法凭度数认定关键物种。
