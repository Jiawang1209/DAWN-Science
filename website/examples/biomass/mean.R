# 在示例文件夹中运行。生物量单位为 g/m²。
plots <- read.csv("plots-b.csv", na.strings = c("", "NA"))
stopifnot("biomass" %in% names(plots), is.numeric(plots$biomass))
x <- plots$biomass
n <- sum(!is.na(x))
if (n == 0) stop("B 组没有有效值")
result <- data.frame(group = "B", n_valid = n, n_missing = sum(is.na(x)),
                     mean_g_m2 = mean(x, na.rm = TRUE))
dir.create("results", showWarnings = FALSE)
write.csv(result, "results/b.csv", row.names = FALSE, quote = FALSE)
