# 哪些微生物的相对丰度会一起变化？
suppressPackageStartupMessages(library(ggNetView))
library(ggplot2)
options(repr.plot.width = 5, repr.plot.height = 4.5,
        repr.plot.res = 130)

# 按平均相对丰度选出前 150 个 ASV
data(otu_rare_relative, package = "ggNetView")
tab <- otu_rare_relative
idx <- order(rowMeans(tab), decreasing = TRUE)
abundance <- tab[head(idx, 150), ]

# 计算 Spearman 相关并校正多重检验
net <- build_graph_from_mat(
  mat = abundance, method = "cor",
  cor.method = "spearman", proc = "BH",
  r.threshold = 0.70, p.threshold = 0.05,
  module.method = "Fast_greedy",
  top_modules = 6, seed = 42
)

# 查看节点、边和连接数最多的 ASV
degree <- igraph::degree(net)
hub <- names(degree)[which.max(degree)]
cat("节点", igraph::vcount(net), "  边", igraph::ecount(net),
    "  连接最多", hub, "  度数", max(degree), "\n")

# 颜色区分模块，节点越大，直接连接越多
p <- ggNetView(
  net, layout = "gephi", seed = 42,
  layout_module = "random",
  node_size = "Degree", node_size_range = c(1, 6),
  node_fill = "Modularity",
  node_fill_values = c(
    "#157C6B", "#E49A46", "#597CC4", "#976BB9",
    "#DA6870", "#64BECB", "#B2C6C5"
  ),
  edge_alpha = 0.38, edge_width = 0.35
) + theme(legend.position = "none")
print(p)
