# 用 31 株黑樱桃树的树干直径拟合材积
library(ggplot2)
options(repr.plot.width = 6, repr.plot.height = 4.2,
        repr.plot.res = 130)

# 1. 核对单位和观测记录
# Girth 记录直径（英寸），Volume 记录材积（立方英尺）
d <- data.frame(
  id = seq_len(nrow(trees)),
  diameter = trees$Girth * 2.54,
  volume = trees$Volume * 0.3048^3
)
stopifnot(all(is.finite(d$diameter)), all(d$diameter > 0),
          all(is.finite(d$volume)), all(d$volume > 0))

# 2. 拟合直线，按截距的正负生成公式
fit <- lm(volume ~ diameter, data = d)
b <- coef(fit)
r2 <- summary(fit)$r.squared
op <- if (b[1] < 0) "-" else "+"
eq <- sprintf("y = %.4fx %s %.3f", b[2], op, abs(b[1]))
label <- sprintf("%s     R² = %.4f", eq, r2)
cat(label, "\n")

# 3. 比较拟合值和实测值，找出偏差较大的树
check <- transform(d,
  fitted = fitted(fit),
  residual = residuals(fit),
  std_residual = rstandard(fit)
)
rmse <- sqrt(mean(check$residual^2))
mae <- mean(abs(check$residual))
ranked <- order(abs(check$std_residual), decreasing = TRUE)
largest <- head(check[ranked, ], 3)
cat(sprintf("样本内 RMSE = %.3f m³    MAE = %.3f m³\n",
            rmse, mae))

# 4. 在观测范围内估计平均材积和单株预测区间
at35 <- data.frame(diameter = 35)
mean35 <- predict(fit, at35, interval = "confidence")
tree35 <- predict(fit, at35, interval = "prediction")

# 5. 同一个模型给出拟合线和均值的 95% 置信带
x <- seq(min(d$diameter), max(d$diameter), length.out = 100)
grid <- data.frame(diameter = x)
band <- cbind(grid, predict(fit, grid, interval = "confidence"))

p <- ggplot(d, aes(x = diameter)) +
  geom_ribbon(data = band, aes(ymin = lwr, ymax = upr),
              fill = "#D2EBE2") +
  geom_line(data = band, aes(y = fit),
            colour = "#0D7160", linewidth = 1.1) +
  geom_point(aes(y = volume), shape = 21, size = 3.4,
             colour = "white", fill = "#436EAA", alpha = 0.9) +
  annotate("text", x = -Inf, y = Inf, label = label,
           hjust = -0.04, vjust = 1.35,
           colour = "#125F53", size = 4.3) +
  labs(x = "Trunk diameter (cm)", y = "Timber volume (m³)",
       title = "Black cherry trees") +
  theme_minimal(base_size = 13) +
  theme(panel.grid.minor = element_blank(),
        panel.grid.major = element_line(colour = "#E6EEEC"),
        plot.title = element_text(face = "bold", colour = "#163D38"),
        plot.margin = margin(16, 20, 12, 12))
print(p)

# 6. 另备一张残差图，在编辑器中运行 print(residual_plot)
residual_plot <- ggplot(check, aes(fitted, residual)) +
  geom_hline(yintercept = 0, linetype = "dashed",
             colour = "#67817A") +
  geom_point(colour = "#177565", size = 2.8) +
  geom_text(data = largest, aes(label = id), nudge_y = 0.025) +
  labs(x = "Fitted volume (m³)", y = "Residual (m³)",
       title = "Observed minus fitted volume") +
  theme_minimal(base_size = 13)
