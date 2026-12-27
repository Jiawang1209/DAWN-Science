import type { AdvancedMode, MethodSettings } from './method-presets.js'

/** Static programs. Field names and paths are supplied by the checked literal
 * builder, never by interpolating the paper's formula or prose. */
const pyMixed = String.raw`# Gaussian random intercepts, REML. Check residuals and the grouping structure.
from statsmodels.regression.mixed_linear_model import MixedLM
group = sample.iloc[:, 2].astype(str).str.strip()
counts = group.value_counts()
if (group == "").any() or (counts >= 2).sum() < 3:
    raise ValueError("Review grouping. At least three groups need repeated measurements")
y, x = matrix.T
if np.ptp(x) == 0 or np.ptp(y) == 0:
    raise ValueError("No variation in response or predictor")
design = pd.DataFrame({"intercept": np.ones(n), "slope": x})
fit = MixedLM(y, design, groups=group.to_numpy()).fit(reml=True, method="powell", disp=False)
if not fit.converged or not np.isfinite(fit.params).all() or fit.scale <= 0:
    raise ValueError("Mixed model failed. Review groups, residuals and scales")
print("Groups:", len(counts), "  Min/max group sizes:", counts.min(), counts.max())
print(fit.summary())
print("Fixed slope:", float(fit.fe_params["slope"]))
if fit.cov_re.iloc[0, 0] < 1e-6 * fit.scale:
    print("Warning: near-zero random intercept variance. Review the model.")`

const rMixed = String.raw`# Gaussian random intercepts, REML. Check residuals and the grouping structure.
group <- factor(trimws(as.character(sample_data[[3]])))
counts <- table(group)
if (any(!nzchar(as.character(group))) || sum(counts >= 2) < 3) {
  stop("Review grouping. At least three groups need repeated measurements")
}
d <- data.frame(y = mat[,1], x = mat[,2], group = group)
if (length(unique(d$x)) < 2 || length(unique(d$y)) < 2) stop("No variation in response or predictor")
fit <- nlme::lme(y ~ x, random = ~ 1 | group, data = d, method = "REML")
if (any(!is.finite(nlme::fixef(fit))) || !is.finite(fit$sigma) || fit$sigma <= 0) stop("Invalid mixed model")
cat("Groups:", length(counts), "  Min/max group sizes:", range(counts), "\n")
print(summary(fit))
cat("Fixed slope:", nlme::fixef(fit)[["x"]], "\n")
if (as.numeric(nlme::VarCorr(fit)[1, "Variance"]) < 1e-6 * fit$sigma^2) {
  message("Warning: near-zero random intercept variance. Review the model.")
}`

// Use identical DerSimonian–Laird estimators across languages. The SE applies
// to the effect estimate, not to the underlying raw observations.
const pyMeta = String.raw`# DerSimonian-Laird random effects. One independent effect per study.
ids = sample.iloc[:, 2].astype(str).str.strip()
if n != len(chosen) or n < 2 or (ids == "").any() or ids.duplicated().any():
    raise ValueError("Supply at least two complete independent studies with unique IDs")
if (matrix[:, 1] <= 0).any():
    raise ValueError("SE or sampling variance must be positive")
yi = matrix[:, 0]
with np.errstate(divide="raise", invalid="raise", over="raise"):
    vi = INPUT_VARIANCE
    weights = 1.0 / vi
    center = np.average(yi, weights=weights)
    q = float(np.sum(weights * (yi - center) ** 2))
    c = float(weights.sum() - weights @ weights / weights.sum())
    if c <= 0 or not np.isfinite(c):
        raise ValueError("Invalid weight range. Review effect variances")
    tau2 = max(0.0, (q - (n - 1)) / c)
    w = 1.0 / (vi + tau2)
    mu = float(np.average(yi, weights=w))
    se = float(np.sqrt(1.0 / w.sum()))
    i2 = max(0.0, 1.0 - (n - 1) / q) * 100 if q > 0 else 0.0
    ci = mu + np.array([-1.0, 1.0]) * 1.959963984540054 * se
    if not np.isfinite([mu, se, q, tau2, i2, *ci]).all():
        raise ValueError("Nonfinite pooled estimate. Review effect variances")
print("Independent studies:", n)
print("DL pooled effect:", mu, "SE:", se, "Normal 95% CI:", *ci)
print("Q:", q, "df:", n-1, "I-squared (%):", i2, "tau-squared:", tau2)
if n < 10:
    print("Few studies: review heterogeneity and normal-approximation uncertainty.")`

const rMeta = String.raw`# DerSimonian-Laird random effects. One independent effect per study.
ids <- trimws(as.character(sample_data[[3]]))
if (n != nrow(chosen) || n < 2 || any(!nzchar(ids)) || anyDuplicated(ids) > 0) {
  stop("Supply at least two complete independent studies with unique IDs")
}
if (any(mat[,2] <= 0)) stop("SE or sampling variance must be positive")
yi <- mat[,1]
vi <- INPUT_VARIANCE
weights <- 1 / vi
center <- weighted.mean(yi, weights)
q <- sum(weights * (yi - center)^2)
den <- sum(weights) - sum(weights^2) / sum(weights)
if (!is.finite(den) || den <= 0) stop("Invalid weight range. Review effect variances")
tau2 <- max(0, (q - (n - 1)) / den)
w <- 1 / (vi + tau2)
mu <- weighted.mean(yi, w)
se <- sqrt(1 / sum(w))
i2 <- if (q > 0) max(0, 1 - (n - 1)/q) * 100 else 0
ci <- mu + c(-1,1) * qnorm(0.975) * se
if (any(!is.finite(c(mu, se, q, tau2, i2, ci)))) stop("Nonfinite pooled estimate. Review effect variances")
cat("Independent studies:", n, "\n")
cat("DL pooled effect:", mu, "SE:", se, "Normal 95% CI:", ci, "\n")
cat("Q:", q, "df:", n-1, "I-squared (%):", i2, "tau-squared:", tau2, "\n")
if (n < 10) message("Few studies: review heterogeneity and normal-approximation uncertainty.")`

// Global Moran I. Equal weights in each row, including all exact k-th-distance
// ties. Build one row at a time instead of allocating an n by n matrix.
const pySpatial = String.raw`# Projected coordinates only. Directed kNN, row standardized, all boundary ties.
k = NEIGHBORS
if not k + 2 <= n <= 3000:
    raise ValueError("Need k + 2 to 3000 complete points")
z = matrix[:, 0] - matrix[:, 0].mean()
xy = matrix[:, 1:]
if np.unique(xy, axis=0).shape[0] != n or np.ptp(z) == 0:
    raise ValueError("Resolve duplicate coordinates or constant values")
neighbors = []
for i in range(n):
    d2 = np.sum((xy - xy[i]) ** 2, axis=1)
    if not np.isfinite(d2).all():
        raise ValueError("Review coordinate scale")
    d2[i] = np.inf
    cutoff = np.partition(d2, k - 1)[k - 1]
    neighbors.append(np.flatnonzero(d2 <= cutoff))
sizes = np.array([len(row) for row in neighbors])
if sizes.min() == n - 1:
    raise ValueError("All sites are neighbors. Choose a smaller k")
src = np.repeat(np.arange(n), sizes)
dst = np.concatenate(neighbors)
w = 1.0 / sizes[src]
def moran(v):
    return float(np.sum(w * v[src] * v[dst]) / (v @ v))
observed = moran(z)
expected = -1.0 / (n - 1)
if not np.isfinite(observed):
    raise ValueError("Nonfinite I. Check value scale")
rng = np.random.default_rng(20261227)
sim = np.array([moran(rng.permutation(z)) for _ in range(999)])
p = (1 + np.count_nonzero(abs(sim - expected) >= abs(observed - expected) - 1e-12)) / 1000
print("k:", k, "Actual neighbors per site:", sizes.min(), "to", sizes.max())
print("Global Moran I:", observed, "Expected:", expected, "Two-sided permutation p:", p)`

const rSpatial = String.raw`# Projected coordinates only. Directed kNN, row standardized, all boundary ties.
k <- NEIGHBORS
if (n < k + 2 || n > 3000) stop("Need k + 2 to 3000 complete points")
z <- mat[,1] - mean(mat[,1])
xy <- mat[,2:3]
if (anyDuplicated(as.data.frame(xy)) || length(unique(z)) < 2) {
  stop("Resolve duplicate coordinates or constant values")
}
neighbors <- lapply(seq_len(n), function(i) {
  d2 <- (xy[,1] - xy[i,1])^2 + (xy[,2] - xy[i,2])^2
  if (any(!is.finite(d2))) stop("Review coordinate scale")
  d2[i] <- Inf
  cutoff <- sort(d2, partial = k)[k]
  which(d2 <= cutoff)
})
sizes <- lengths(neighbors)
if (min(sizes) == n - 1) stop("All sites are neighbors. Choose a smaller k")
src <- rep(seq_len(n), sizes)
dst <- unlist(neighbors, use.names = FALSE)
w <- 1 / sizes[src]
moran <- function(v) sum(w * v[src] * v[dst]) / sum(v^2)
observed <- moran(z)
expected <- -1 / (n - 1)
if (!is.finite(observed)) stop("Nonfinite I. Check value scale")
sim <- withr::with_seed(20261227, replicate(999, moran(sample(z))))
p <- (1 + sum(abs(sim - expected) >= abs(observed - expected) - 1e-12)) / 1000
cat("k:", k, "Actual neighbors per site:", range(sizes), "\n")
cat("Global Moran I:", observed, "Expected:", expected, "Two-sided permutation p:", p, "\n")`

const pySem = String.raw`# Just-identified recursive observed-variable SEM, independent Gaussian errors.
# Equation-wise OLS yields the unstandardized path estimates for this model.
if n < 5 or np.linalg.matrix_rank(matrix - matrix.mean(axis=0)) < 3:
    raise ValueError("Need at least five complete observations with full-rank covariance")
y, x, m = matrix.T
first = np.column_stack((np.ones(n), x))
second = np.column_stack((first, m))
a = np.linalg.lstsq(first, m, rcond=None)[0][1]
_, direct, b = np.linalg.lstsq(second, y, rcond=None)[0]
print("a:", a, "b:", b, "Direct:", direct)
print("Indirect:", a*b, "Total:", direct + a*b)
print("Observed-variable path estimates only. Zero fit df. No causal identification.")`

const rSem = String.raw`# Just-identified recursive observed-variable SEM, independent Gaussian errors.
if (n < 5 || qr(scale(mat, center = TRUE, scale = FALSE))$rank < 3) {
  stop("Need at least five complete observations with full-rank covariance")
}
d <- data.frame(y = mat[,1], x = mat[,2], m = mat[,3])
model <- '
  m ~ a*x
  y ~ direct*x + b*m
  indirect := a*b
  total := direct + a*b
'
fit <- lavaan::sem(model, data = d, estimator = "ML")
if (!lavaan::lavInspect(fit, "converged")) stop("Path model did not converge")
pe <- lavaan::parameterEstimates(fit)
print(pe[pe$op %in% c("~",":="), c("lhs","op","rhs","est","se","ci.lower","ci.upper")])
cat("Indirect:", pe$est[pe$lhs == "indirect"], "Total:", pe$est[pe$lhs == "total"], "\n")
message("Observed-variable path estimates only. Zero fit df. No causal identification.")`

export function advancedScript(mode: AdvancedMode, python: boolean, options: MethodSettings) {
  const labeled = mode === 'meta' || mode === 'mixed'
  const program = {
    mixed: python ? pyMixed : rMixed,
    meta: python ? pyMeta : rMeta,
    spatial: python ? pySpatial : rSpatial,
    sem: python ? pySem : rSem,
  }[mode]
  const variable = python ? 'matrix[:, 1]' : 'mat[,2]'
  const variance = options.precision === 'variance' ? variable : variable + (python ? ' ** 2' : '^2')
  const script = program.replace('INPUT_VARIANCE', variance).replace('NEIGHBORS', String(options.neighbors))
  const prep = python
    ? [
        'import numpy as np',
        'sample = chosen.dropna().copy()',
        'n = len(sample)',
        'print("Complete observations:", n, "/", len(chosen))',
        'numeric = sample.iloc[:, :' + (labeled ? 2 : 3) + ']',
        'if not all(pd.api.types.is_numeric_dtype(t) and not pd.api.types.is_bool_dtype(t) for t in numeric.dtypes):',
        '    raise ValueError("Check numeric inputs for invalid text or units")',
        'matrix = numeric.to_numpy(dtype=float)',
        'if not np.isfinite(matrix).all():',
        '    raise ValueError("Use finite numeric values")',
      ]
    : [
        'sample_data <- chosen[complete.cases(chosen), , drop = FALSE]',
        'n <- nrow(sample_data)',
        'cat("Complete observations:", n, "/", nrow(chosen), "\\n")',
        'values <- sample_data[, 1:' + (labeled ? 2 : 3) + ', drop = FALSE]',
        'if (!all(vapply(values, is.numeric, logical(1)))) stop("Check numeric inputs for invalid text or units")',
        'mat <- as.matrix(values)',
        'if (any(!is.finite(mat))) stop("Use finite numeric values")',
      ]
  return [...prep, ...script.split('\n')]
}
