import type { DraftLanguage, DraftMode } from './method-model.js'
export const ecologyModes = ['forest', 'diversity', 'correlation', 'anova', 'custom'] as const
export type EcologyMode = (typeof ecologyModes)[number]
export type EcologySettings = {
  trees: number
  folds: number
  seed: number
  mtry: 'sqrt' | 'third' | 'all'
  grouped: boolean
  save: boolean
  rank: boolean
  custom: string
}
export const initialEcology: EcologySettings = {
  trees: 500,
  folds: 5,
  seed: 42,
  mtry: 'sqrt',
  grouped: false,
  save: false,
  rank: false,
  custom: '',
}
export function isEcology(mode: DraftMode): mode is EcologyMode {
  return ecologyModes.some((m) => m === mode)
}
export function defaultsFromSource(text: string): EcologySettings {
  const n = text
    .normalize('NFKC')
    .replace(/[‐‑–—−]/g, '-')
    .replace(/-\s*\n\s*(?=[a-z])/gi, '-')
  // Never take a range endpoint, a list member, or a setting from just
  // one of two incompatible analyses as the paper's single chosen value.
  function uniqueNumber(pattern: RegExp, min: number, max: number, fallback: number) {
    const found = new Set<number>()
    for (const match of n.matchAll(pattern)) {
      const before = /^\d/.test(match[0])
        ? n
            .slice(Math.max(match.index - 48, 0), match.index)
            .replace(/(?:ntree|n_estimators|mtry)\s*(?:=|:|was set to)\s*\d+\s*(?:[,;]|and)\s*$/i, '')
        : ''
      const after = n
        .slice(match.index + match[0].length, match.index + match[0].length + 48)
        .replace(/^\s*(?:[,;]|and)\s*\d+(?:[ -]?fold\s+(?:cross[ -]?validation|cv)\b|\s*折交叉验证)/i, '')
      const value = Number(match[1])
      if (
        !Number.isSafeInteger(value) ||
        value < min ||
        value > max ||
        /(?:\d\s*(?:fold\s*)?(?:[-~.,:/+×*、]|to|and|or|至|到|和|或)|[<>≤≥±])\s*$/i.test(before) ||
        /^(?:[a-z_%]|\.\d|\s*(?:%|[+×*/^±]|(?:[-~,;:、]|\.\.\.|to|and|or|至|到|和|或)\s*\d))/i.test(after)
      )
        return fallback
      found.add(value)
    }
    return found.size === 1 ? [...found][0]! : fallback
  }
  const trees = uniqueNumber(
    /(?:\b(?:ntree|n_estimators|number of trees)\b|树(?:的)?数量|树数)\s*(?:=|:|was set to|设为|设置为|为)\s*(\d+)/gi,
    10,
    5000,
    initialEcology.trees,
  )
  const folds = uniqueNumber(
    /(?<![a-z0-9_])(\d+)(?:[ -]?fold\s+(?:cross[ -]?validation|cv)\b|\s*折交叉验证)/gi,
    2,
    10,
    initialEcology.folds,
  )
  // Only accept an explicit template formula. A fixed mtry cannot be
  // extrapolated to a project with a different number of predictors.
  const choices = Array.from(n.matchAll(/\bmtry\s*(?:=|:|was set (?:to|as))\s*([^\n;。；，,]{1,80})/gi), (m) => {
    const rhs = m[1]!.split(/\.(?:\s|$)/, 1)[0]!.trim()
    if (/^(?:p\s*\/\s*3|floor\(\s*p\s*\/\s*3\s*\))$/i.test(rhs)) return 'third'
    if (/^(?:all (?:features|predictors|variables)|全部(?:变量|特征))$/i.test(rhs)) return 'all'
    return 'sqrt'
  })
  return {
    ...initialEcology,
    trees,
    folds,
    mtry: choices.length === 1 ? choices[0]! : initialEcology.mtry,
    rank: /spearman|斯皮尔曼/i.test(n),
  }
}
export function ecologyChecks(m: EcologyMode, count: number, s: EcologySettings) {
  if (m === 'forest')
    return (
      count >= (s.grouped ? 3 : 2) &&
      count <= 102 &&
      [s.trees, s.folds, s.seed].every(Number.isSafeInteger) &&
      s.trees >= 10 &&
      s.trees <= 5000 &&
      s.folds >= 2 &&
      s.folds <= 10 &&
      s.seed >= 0 &&
      s.seed < 2147483647 &&
      ['sqrt', 'third', 'all'].includes(s.mtry)
    )
  if (m === 'diversity') return count >= 2
  if (m === 'custom') return count >= 1 && !!s.custom.trim() && s.custom.length <= 10000 && !s.custom.includes('\0')
  return count === 2
}
export function ecologyPackages(m: EcologyMode, lang: DraftLanguage) {
  if (m === 'forest') return lang === 'R' ? ['randomForest', 'withr'] : ['numpy', 'scikit-learn']
  if (m === 'custom') return []
  return lang === 'R' ? [] : m === 'diversity' ? ['numpy'] : ['numpy', 'scipy']
}
function forest(py: boolean, s: EcologySettings) {
  const { folds, trees, seed, grouped } = s
  if (py)
    return [
      'import numpy as np',
      'from sklearn.ensemble import RandomForestRegressor',
      'from sklearn.model_selection import GroupKFold, KFold',
      'd = chosen.dropna()',
      'print("Complete rows:", len(d), "/", len(chosen))',
      'y = d.iloc[:, 0].to_numpy(dtype=float)',
      'X = d.iloc[:, 1' + (grouped ? ':-1' : ':') + '].astype(float)',
      'if not np.isfinite(y).all() or not np.isfinite(X.to_numpy()).all() or np.unique(y).size < 2: raise ValueError("Check response and numeric predictors")',
      'k, seed, trees = ' + [folds, seed, trees].join(', '),
      'if len(d) < 2*k: raise ValueError("Too few complete cases for requested folds")',
      'p = X.shape[1]',
      'mtry = ' + (s.mtry === 'sqrt' ? 'max(1, int(np.sqrt(p)))' : s.mtry === 'third' ? 'max(1,p//3)' : 'p'),
      'def fit(a,b):',
      '    return RandomForestRegressor(n_estimators=trees, max_features=mtry, random_state=seed, n_jobs=1).fit(a,b)',
      ...(grouped
        ? [
            'groups = d.iloc[:, -1].astype(str)',
            'if groups.nunique() < k: raise ValueError("Not enough independent groups")',
            'splits = GroupKFold(k).split(X,y,groups)',
          ]
        : ['splits = KFold(k, shuffle=True, random_state=seed).split(X)']),
      'pred = np.full(len(y), np.nan)',
      'fold = np.zeros(len(y), dtype=int)',
      'for i,(train,test) in enumerate(splits,start=1):',
      '    fold[test] = i',
      '    if np.unique(y[train]).size<2: raise ValueError("Constant training response")',
      '    pred[test] = fit(X.iloc[train],y[train]).predict(X.iloc[test])',
      'print("RF folds, trees, mtry:", k, trees, mtry)',
      'print("OOF RMSE:", np.sqrt(np.mean((pred-y)**2)))',
      'print("OOF R2:", 1-np.sum((pred-y)**2)/np.sum((y-y.mean())**2))',
      'full = fit(X,y)',
      'print("Full-fit impurity importance (not causal)")',
      'print(pd.Series(full.feature_importances_, index=X.columns).sort_values(ascending=False))',
      ...(s.save ? ['out = pd.DataFrame({"input_row":d.index+1,"fold":fold,"observed":y,"prediction_oof":pred})'] : []),
    ]
  return [
    'd <- chosen[stats::complete.cases(chosen), , drop=FALSE]',
    'cat("Complete rows:",nrow(d),"/",nrow(chosen),"\\n")',
    'y <- d[[1]]',
    'X <- d[,2:(ncol(d)' + (grouped ? '-1' : '') + '),drop=FALSE]',
    'stopifnot(is.numeric(y), all(is.finite(y)), length(unique(y))>1, all(vapply(X,is.numeric,logical(1))), all(is.finite(as.matrix(X))))',
    'k <- ' + folds + 'L; seed <- ' + seed + 'L; trees <- ' + trees + 'L',
    'stopifnot(nrow(d)>=2*k)',
    'p <- ncol(X)',
    'mtry <- ' + (s.mtry === 'sqrt' ? 'max(1L,floor(sqrt(p)))' : s.mtry === 'third' ? 'max(1L,p%/%3L)' : 'p'),
    'fit <- function(a,b) randomForest::randomForest(x=a,y=b,ntree=trees,mtry=mtry)',
    'withr::with_seed(seed, {',
    ...(grouped
      ? [
          '  group <- as.character(d[[ncol(d)]])',
          '  ids <- unique(group); stopifnot(length(ids)>=k)',
          '  fold <- sample(rep(seq_len(k),length.out=length(ids)))[match(group,ids)]',
        ]
      : ['  fold <- sample(rep(seq_len(k),length.out=nrow(d)))']),
    '  pred <- rep(NA_real_,length(y))',
    '  for(i in seq_len(k)) {',
    '    test <- fold == i',
    '    stopifnot(length(unique(y[!test]))>1)',
    '    pred[test] <- stats::predict(fit(X[!test,,drop=FALSE],y[!test]),X[test,,drop=FALSE])',
    '  }',
    '  full <- fit(X,y)',
    '})',
    'cat("RF folds, trees, mtry:",k,trees,mtry,"\\n")',
    'cat("OOF RMSE:", sqrt(mean((pred-y)^2)), "\\n")',
    'cat("OOF R2:",1-sum((pred-y)^2)/sum((y-mean(y))^2),"\\n")',
    'print("Full-fit impurity importance (not causal)")',
    'print(randomForest::importance(full,type=2))',
    ...(s.save
      ? ['out <- data.frame(input_row=which(stats::complete.cases(chosen)),fold=fold,observed=y,prediction_oof=pred)']
      : []),
  ]
}
function diversity(py: boolean, save: boolean) {
  return py
    ? [
        'import numpy as np',
        'a = chosen.to_numpy(dtype=float)',
        'if not np.isfinite(a).all() or (a < 0).any(): raise ValueError("Expect finite non-negative abundances, no missing cells")',
        'total = a.sum(axis=1)',
        'if (total<=0).any() or not np.isfinite(total).all(): raise ValueError("Empty sample or invalid total")',
        'proportions = a/total[:,None]',
        's = (a>0).sum(axis=1)',
        'h = -(proportions*np.log(np.where(proportions>0,proportions,1.0))).sum(axis=1)',
        'd = (proportions**2).sum(axis=1)',
        'j = np.divide(h, np.log(s), out=np.full(len(s), np.nan), where=s>1)',
        'metrics = pd.DataFrame({"Shannon":h,"Richness":s,"Simpson_1mD":1-d,"InvSimpson":1/d,"Pielou":j})',
        'print(metrics.describe())',
        ...(save
          ? [
              'if any(c in df.columns for c in metrics.columns): raise ValueError("Result columns already exist")',
              'out = pd.concat([df,metrics],axis=1)',
            ]
          : []),
      ]
    : [
        'stopifnot(all(vapply(chosen,is.numeric,logical(1))))',
        'a <- as.matrix(chosen)',
        'stopifnot(all(is.finite(a)), all(a>=0),all(rowSums(a)>0), all(is.finite(rowSums(a))))',
        'p <- a/rowSums(a)',
        's <- rowSums(a>0)',
        'h <- -rowSums(p*log(ifelse(p>0,p,1)))',
        'd <- rowSums(p^2)',
        'metrics <- data.frame(Shannon=h,Richness=s,Simpson_1mD=1-d,InvSimpson=1/d,Pielou=ifelse(s>1,h/log(s),NA_real_))',
        'print(summary(metrics))',
        ...(save ? ['stopifnot(!any(names(metrics) %in% names(df)))', 'out <- cbind(df,metrics)'] : []),
      ]
}
export function ecologyBody(m: EcologyMode, py: boolean, s: EcologySettings) {
  if (m === 'custom') return s.custom.split(/\r?\n/)
  if (m === 'diversity' || m === 'forest') {
    const body = m === 'forest' ? forest(py, s) : diversity(py, s.save)
    if (s.save) {
      const prefix = 'dawn-' + m + '-'
      body.push(
        ...(py
          ? [
              'import tempfile',
              'with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",newline="",dir=".",prefix="' +
                prefix +
                '",suffix=".csv",delete=False) as f:',
              '    out.to_csv(f,index=False)',
              'print("DAWN CSV:", Path(f.name).name)',
            ]
          : [
              'dest <- tempfile(pattern="' + prefix + '",tmpdir=".",fileext=".csv")',
              'stopifnot(!file.exists(dest))',
              'utils::write.csv(out,dest,row.names=FALSE,na="",fileEncoding="UTF-8")',
              'cat("DAWN CSV:",basename(dest),"\\n")',
            ]),
      )
    }
    return body
  }
  const corr = m === 'correlation'
  return py
    ? [
        'import numpy as np',
        'from scipy import stats',
        'd = chosen.dropna()',
        'print("Complete pairs:",len(d),"/",len(chosen))',
        'y = d.iloc[:,0].to_numpy(dtype=float)',
        'if len(y)<3 or not np.isfinite(y).all() or np.unique(y).size<2: raise ValueError("Check response and complete records")',
        ...(corr
          ? [
              'x = d.iloc[:,1].to_numpy(dtype=float)',
              'if not np.isfinite(x).all() or np.unique(x).size<2: raise ValueError("Check predictor")',
              'print(stats.' + (s.rank ? 'spearmanr' : 'pearsonr') + '(x,y))',
            ]
          : [
              'groups = [part.iloc[:,0].to_numpy(dtype=float) for _,part in d.groupby(cols[1], observed=True)]',
              'if len(groups)<2 or min(map(len,groups))<2 or all(np.ptp(g)==0 for g in groups): raise ValueError("Check groups and residual variance")',
              'print(stats.f_oneway(*groups))',
            ]),
      ]
    : [
        'd <- stats::na.omit(data.frame(y=chosen[[1]],x=chosen[[2]]))',
        'cat("Complete pairs:", nrow(d), "/", nrow(chosen),"\\n")',
        'stopifnot(nrow(d)>=3,is.numeric(d$y),all(is.finite(d$y)),length(unique(d$y))>1)',
        ...(corr
          ? [
              'stopifnot(is.numeric(d$x),all(is.finite(d$x)),length(unique(d$x))>1)',
              'print(stats::cor.test(d$x,d$y,method="' + (s.rank ? 'spearman' : 'pearson') + '",exact=FALSE))',
            ]
          : [
              'd$x <- factor(d$x)',
              'stopifnot(nlevels(d$x)>1, all(table(d$x)>=2), any(tapply(d$y,d$x,stats::var)>0))',
              'print(summary(stats::aov(y ~ x,data=d)))',
            ]),
      ]
}
