# 用 ggNetView 构建微生物关联网络

在 DAWN 的「设置 → 内核」选择 R，打开本文件夹中的 network.R，点「编辑脚本」后再点「运行」。脚本读取 ggNetView 自带的 otu_rare_relative，不读取个人数据，也不调用模型 API。

本例在 R 4.6.1、IRkernel 1.3.2、ggNetView 0.3.0、igraph 2.3.3、ggplot2 4.0.3 下验证。若尚未安装，请先阅读 [ggNetView 安装说明](https://github.com/Jiawang1209/ggNetView/tree/v0.3.0#installation)，在配好编译环境的 R 中执行以下命令。

```r
install.packages(c("IRkernel", "remotes"))
remotes::install_github("Jiawang1209/ggNetView@v0.3.0", upgrade = "never")
```

也可在解压目录运行 `Rscript --vanilla network.R`。在默认的非交互 PDF 图形设备下，输出图会写入当前目录的 Rplots.pdf。请用空目录运行，避免覆盖同名文件。

脚本筛选平均相对丰度最高的 150 个 ASV，保留 Spearman 相关系数绝对值至少为 0.70 且 BH 校正后 P 值小于 0.05 的边。应得到 107 个节点和 268 条边。ASV_41 的度数最高，为 24。浅灰色直线表示关联。点的颜色区分模块，大小表示度数。

图形使用 `layout = "gephi"` 和默认的 `layout_module = "random"`，随机种子设为 42。把模块排布改成 `layout_module = "adjacent"` 即可对比相邻排布。只调整布局不会改变节点和连线的数量。

将 r.threshold 改为 0.75，重新运行应得到 75 个节点、142 条边。相关网络不能单独证明物种间的直接相互作用。
