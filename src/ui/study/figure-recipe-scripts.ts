import { studyMissing, type StudyDataset } from '../../protocol/literature-window.js'
import type { FigureRecipe } from './figure-recipe.js'

const q = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
const na = studyMissing.map(q).join(', ')
const one = (v: FigureRecipe) => v.kind === 'histogram'
const categorical = (v: FigureRecipe) => ['mean', 'bar', 'box'].includes(v.kind)
const names = (v: FigureRecipe) => [v.x, ...(one(v) ? [] : [v.y]), v.group, v.facet].filter(Boolean).map(q).join(', ')
const keys = (v: FigureRecipe) =>
  ['"X"', ...(one(v) ? [] : ['"Y"']), ...(v.group ? ['"G"'] : []), ...(v.facet ? ['"F"'] : [])].join(', ')
const yl = (v: FigureRecipe) => {
  const axis = v.ylabel.trim() || (one(v) ? 'Count' : v.y)
  if (v.kind !== 'mean' && v.kind !== 'bar') return q(axis)
  return q(axis + ' · ' + { se: 'mean ± SE', sd: 'mean ± SD', ci95: 'mean (95% t CI)', none: 'mean' }[v.error])
}
const xl = (v: FigureRecipe) => q(v.xlabel.trim() || v.x)
const indent = (s: string, spaces = 4) =>
  s
    .split('\n')
    .map((l) => ' '.repeat(spaces) + l)
    .join('\n')

function pyLayer(v: FigureRecipe) {
  switch (v.kind) {
    case 'scatter':
      return `ax.scatter(x, y, color=color, s=34*size**2, alpha=.78, linewidths=.55, edgecolors="white", label=label)
${
  v.fit
    ? `# Descriptive OLS within each series. Check independence before inference.
if len(x) >= 3 and np.ptp(x)>0:
    slope, intercept = np.polyfit(x,y,1)
    ends = np.array([x.min(),x.max()])
    ax.plot(ends, slope*ends+intercept, lw=1.75*size, color=color)
    print("OLS", panel, label, "n, intercept, slope:", len(x), intercept, slope)
else:
    print("Insufficient X variation or fewer than 3 pairs, omitted OLS:", panel, label)`
    : ''
}`
    case 'line':
      return `# Repeated abscissas are averaged within the selected group and panel.
curve = sub.groupby("X", sort=True)["Y"].mean()
ax.plot(curve.index, curve.values, "-o", lw=1.65*size, ms=4.8*size, color=color, label=label)
print("Line", panel, label, "observations, unique positions:", len(sub), len(curve))`
    case 'histogram':
      return `ax.hist(x, bins=edges, color=color, alpha=.65, label=label, edgecolor="white", linewidth=.55)`
    case 'box':
      return `for i, level in enumerate(levels):
    values = sub.loc[sub.X == level,"Y"]
    if values.empty: continue
    ax.boxplot(values, ${v.flip ? 'vert=False, ' : ''}positions=[i+offset], widths=width*.82, manage_ticks=False, patch_artist=True,
               boxprops=dict(facecolor=color, edgecolor=color, alpha=.72), medianprops=dict(color="#19272f", lw=1.4),
               whiskerprops=dict(color=color), capprops=dict(color=color),
               flierprops=dict(marker="o", markersize=3*size, markerfacecolor=color, markeredgecolor=color))`
    default:
      return `stat = sub.groupby("X", sort=False)["Y"].agg(["mean","count","std"])
pos = np.array([levels.index(t) for t in stat.index]) + offset
avg = stat["mean"].to_numpy()
${v.kind === 'bar' ? (v.flip ? 'ax.barh(pos, avg, height=' : 'ax.bar(pos, avg, width=') + 'width*.86, color=color, alpha=.88, label=label)' : 'ax.scatter(' + (v.flip ? 'avg, pos' : 'pos, avg') + ', color=color, s=46*size**2, zorder=4, label=label)'}
${
  v.error === 'none'
    ? ''
    : `n = stat["count"].to_numpy()
delta = stat["std"].to_numpy()${v.error === 'sd' ? '' : ' / np.sqrt(n)'}${v.error === 'ci95' ? ' * t.ppf(.975,n-1)' : ''}
valid = n >= 2
if not valid.all(): print("Omitted error bars (n < 2):", panel, label, list(stat.index[~valid]))
if valid.any():
    ax.errorbar(${v.flip ? 'avg[valid], pos[valid], xerr' : 'pos[valid], avg[valid], yerr'}=delta[valid], ls="none", color=${v.kind === 'bar' ? '"#26343b"' : 'color'}, capsize=3*size, lw=1.3*size, zorder=3)
stat["${v.error}"] = delta`
}
print("Mean by X", panel, label)
print(stat.to_string())`
  }
}

// Separate drawing and display. A shared kernel may own other figures, style
// settings and plot devices. No global show(), close('all') or rc updates.
export function pythonFigure(d: StudyDataset, v: FigureRecipe, source: string, project: boolean, order: string[] = []) {
  const flip = v.flip && categorical(v)
  const py = `import hashlib, sys, io
from pathlib import Path
import pandas as pd
import numpy as np
from matplotlib.figure import Figure
from matplotlib.patches import Patch
from matplotlib import font_manager
${v.error === 'ci95' && (v.kind === 'bar' || v.kind === 'mean') ? 'from scipy.stats import t' : ''}
print("Design reference:", ${q(source)})
path = Path(${project ? q(d.name) : 'sys.argv[1]'})
if hashlib.sha256(path.read_bytes()).hexdigest() != ${q(d.fingerprint)}:
    raise ValueError("File differs from reviewed version")
raw = pd.${d.delimiter === 'xlsx' ? 'read_excel(path, sheet_name=0, engine="openpyxl"' : 'read_csv(path, sep=' + q(d.delimiter) + ', encoding="utf-8-sig"'},
              dtype=str, keep_default_na=False, na_values=[${na}])
df = raw.loc[:, [${names(v)}]].copy()
df.columns = [${keys(v)}]
df = df.dropna().copy()
${v.group ? '' : 'df["G"] = "All"'}
${v.facet ? '' : 'df["F"] = "All"'}
for name in [${one(v) ? '"X"' : categorical(v) ? '"Y"' : '"X","Y"'}]:
    df[name] = pd.to_numeric(df[name], errors="raise").astype(float)
    if not np.isfinite(df[name]).all(): raise ValueError("Non-finite value in "+name)
print("Complete observations:",len(df),"/",len(raw))
if not len(df): raise ValueError("No complete cases")
groups, panels = df.G.unique().tolist(), df.F.unique().tolist()
colors = [${v.colors.map(q).join(', ')}]
if len(groups)>len(colors) or len(panels)>12:
    raise ValueError("Select at most 8 groups and 12 panels")
${
  categorical(v)
    ? `levels = df.X.unique().tolist()
${
  order.length
    ? `requested = [${order.map(q).join(', ')}]
if len(requested) != len(levels) or set(requested) != set(levels):
    raise ValueError("Category order must match all observed X levels exactly: "+repr(levels))
levels = requested`
    : ''
}
${flip ? 'levels.reverse()  # Display first category at the top' : ''}
if len(levels)>24: raise ValueError("Select at most 24 categories")
width = .78 / len(groups)`
    : one(v)
      ? 'edges = np.histogram_bin_edges(df.X, bins=20)'
      : ''
}
size = ${v.scale}
nc = min(len(panels), ${v.columns})
nr = (len(panels) + nc - 1)//nc
fig = Figure(figsize=(6.4 if nc==1 else 4*nc, 4.4 if nr==1 else 3.35*nr), layout="constrained")
axes = fig.subplots(nr, nc, squeeze=False, sharex=True, sharey=True).flatten()
for extra in axes[len(panels):]: extra.remove()
for j,panel in enumerate(panels):
    ax = axes[j]
    for k, label in enumerate(groups):
        sub = df.loc[(df.G == label) & (df.F == panel)]
        if sub.empty: continue
        color = colors[k]
        x = sub.X.to_numpy()
        ${one(v) ? '' : 'y = sub.Y.to_numpy()'}
        ${categorical(v) ? 'offset = width*(k-(len(groups)-1)/2)' : ''}
${indent(pyLayer(v), 8)}
    ${flip ? 'ax.set_yticks(range(len(levels)), levels)' : categorical(v) ? 'ax.set_xticks(range(len(levels)), levels, rotation=28 if len(levels)>4 else 0, ha="right" if len(levels)>4 else "center")' : ''}
    ${v.facet ? 'ax.set_title(str(panel), loc="left", fontweight="bold", fontsize=11*size)' : ''}
    ax.set_xlabel(${flip ? yl(v) : xl(v)}, fontsize=11*size)
    ax.set_ylabel(${flip ? xl(v) : yl(v)}, fontsize=11*size)
    ax.tick_params(labelsize=9*size, labelbottom=True, labelleft=True)
    ax.set_axisbelow(True)
    ax.spines[["right","top"]].set_visible(False)
    ${v.grid ? 'ax.grid(axis="' + (flip ? 'x' : 'y') + '",color="#dce5e2",lw=.65)' : ''}
${v.group ? 'axes[nc-1].legend(handles=[Patch(facecolor=c) for c in colors[:len(groups)]], labels=groups, title=' + q(v.group) + ', loc="upper left",bbox_to_anchor=(1,1), frameon=False,fontsize=9*size)' : ''}
${v.title.trim() ? 'fig.suptitle(' + q(v.title.trim()) + ', weight="bold",fontsize=14*size)' : ''}
fonts = {f.name for f in font_manager.fontManager.ttflist}
font = next((s for s in ("PingFang SC", "Noto Sans CJK SC","Microsoft YaHei","SimHei","Heiti TC") if s in fonts), None)
from matplotlib.text import Text
for obj in fig.findobj(Text):
    obj.set_parse_math(False)
    obj.set_usetex(False)
    if font and not obj.get_text().isascii(): obj.set_fontfamily(["DejaVu Sans",font])
image = io.BytesIO()
fig.savefig(image, format="png", dpi=${v.save ? 300 : 145}, facecolor="white")
${
  v.save
    ? `import tempfile
with tempfile.NamedTemporaryFile(dir=Path.cwd(),prefix="dawn-figure-",suffix=".png",delete=False) as out:
    out.write(image.getvalue())
    print("Saved",out.name)`
    : ''
}
if "ipykernel" in sys.modules:
    from IPython.display import Image, display
    display(Image(data=image.getvalue(),width=min(1280,int(fig.get_figwidth()*125))))
${v.save ? '' : 'else: print("Preview requires a notebook kernel. Enable PNG export to save from the command line.")'}`
  return py
}

function rLayer(v: FigureRecipe) {
  switch (v.kind) {
    case 'scatter':
      return `g <- ggplot2::ggplot(df,ggplot2::aes(X,Y,colour=G,group=G)) +
  ggplot2::geom_point(size=2.4*size,alpha=.8)
${
  v.fit
    ? `# Descriptive OLS within each series. Check independence before inference.
fits <- lapply(split(df,list(as.integer(df$F),as.integer(df$G)),drop=TRUE),function(z) {
  if(nrow(z)<3 || length(unique(z$X))<2){
    message("Insufficient X variation or fewer than 3 pairs, omitted OLS in ",z$F[[1]]," ",z$G[[1]])
    return(NULL)
  }
  fit <- stats::lm(Y~X,data=z)
  print(data.frame(panel=z$F[1],group=z$G[1],n=nrow(z),intercept=stats::coef(fit)[[1]],slope=stats::coef(fit)[[2]]))
  line <- data.frame(X=range(z$X),F=z$F[1],G=z$G[1])
  line$Y <- stats::predict(fit,newdata=line)
  line
})
lines_df <- do.call(rbind,fits)
if (nrow(as.data.frame(lines_df))>0) g <- g+ggplot2::geom_line(data=lines_df,linewidth=.79*size)`
    : ''
}`
    case 'line':
      return `# Repeated abscissas are averaged within the selected group and panel.
curve <- stats::aggregate(Y ~ X+G+F,df,mean)
cat("Observations, unique positions:",nrow(df),nrow(curve),"\\n")
g <- ggplot2::ggplot(curve,ggplot2::aes(X,Y,colour=G,group=G)) +
  ggplot2::geom_line(linewidth=.76*size)+ggplot2::geom_point(size=2.1*size)`
    case 'box':
      return `g <- ggplot2::ggplot(df,ggplot2::aes(X,Y,fill=G)) +
  ggplot2::geom_boxplot(alpha=.76,width=.72,outlier.size=1.8*size,linewidth=.45)`
    case 'histogram':
      return `rng <- range(df$X)
if (diff(rng)==0) rng <- rng + c(-.5,.5)
g <- ggplot2::ggplot(df,ggplot2::aes(x=X,fill=G)) +
  ggplot2::geom_histogram(breaks=seq(rng[1],rng[2],length.out=21),position="identity",alpha=.7,colour="white",linewidth=.2)`
    default:
      return `stats_df <- do.call(rbind,lapply(split(df,list(as.integer(df$X),as.integer(df$G),as.integer(df$F)),drop=TRUE),function(z){
  n <- nrow(z)
  avg <- mean(z$Y)
  span <- ${v.error === 'none' ? '0' : 'if (n<2) NA_real_ else stats::sd(z$Y)' + (v.error === 'sd' ? '' : '/sqrt(n)') + (v.error === 'ci95' ? '*stats::qt(.975,n-1)' : '')}
  data.frame(X=z$X[1],G=z$G[1],F=z$F[1],Y=avg,n=n,delta=span)
}))
print(stats_df)
${v.error !== 'none' ? 'if (any(stats_df$n < 2)) message("Omitted error bars (n < 2)")' : ''}
dodge <- ggplot2::position_dodge(width=.79)
g <- ggplot2::ggplot(stats_df,ggplot2::aes(X,Y,group=G,${v.kind === 'bar' ? 'fill' : 'colour'}=G)) +
  ${v.kind === 'bar' ? 'ggplot2::geom_col(position=dodge,width=.67,alpha=.9)' : 'ggplot2::geom_point(position=dodge,size=2.8*size)'}
${v.error === 'none' ? '' : 'g <- g+ggplot2::geom_errorbar(ggplot2::aes(ymin=Y-delta,ymax=Y+delta),position=dodge,width=.21,linewidth=.56*size,na.rm=TRUE)'}`
  }
}
export function rFigure(d: StudyDataset, v: FigureRecipe, source: string, project: boolean, order: string[] = []) {
  const colored = v.kind === 'scatter' || v.kind === 'mean' || v.kind === 'line' ? 'colour' : 'fill'
  return `message("Design reference: ",${q(source)})
path <- ${project ? q(d.name) : 'commandArgs(trailingOnly=TRUE)[[1]]'}
stopifnot(digest::digest(file=path,algo="sha256")==${q(d.fingerprint)})
raw <- ${d.delimiter === 'xlsx' ? 'as.data.frame(readxl::read_excel(path,sheet=1,col_types="text",trim_ws=FALSE,.name_repair="minimal",na=c(' + na + ')))' : 'utils::read.csv(path,sep=' + q(d.delimiter) + ',fileEncoding="UTF-8-BOM",colClasses="character",check.names=FALSE,na.strings=c(' + na + '))'}
fields <- c(${names(v)})
stopifnot(all(fields %in% names(raw)))
df <- raw[,fields,drop=FALSE]
names(df) <- c(${keys(v)})
df <- df[stats::complete.cases(df),,drop=FALSE]
cat("Complete observations:",nrow(df),"/",nrow(raw),"\\n")
if (!nrow(df)) stop("No complete cases")
${v.group ? '' : 'df$G <- "All"'}
${v.facet ? '' : 'df$F <- "All"'}
for(nm in c(${one(v) ? '"X"' : categorical(v) ? '"Y"' : '"X","Y"'})){
  df[[nm]] <- as.numeric(df[[nm]])
  if(any(!is.finite(df[[nm]]))) stop("Invalid or non-finite value in ",nm)
}
for(nm in c("G","F")) df[[nm]] <- factor(df[[nm]],levels=unique(df[[nm]]))
${
  categorical(v)
    ? `observed <- unique(df$X)
${
  order.length
    ? `requested <- c(${order.map(q).join(', ')})
if(length(requested)!=length(observed) || !setequal(requested,observed))
  stop("Category order must match all observed X levels exactly: ",paste(observed,collapse=", "))
observed <- requested`
    : ''
}
df$X <- factor(df$X,levels=${v.flip ? 'rev(observed)' : 'observed'})`
    : ''
}
colors <- c(${v.colors.map(q).join(', ')})
panels <- nlevels(df$F)
if(nlevels(df$G)>length(colors)||panels>12) stop("Select at most 8 groups and 12 panels")
${categorical(v) ? 'if(nlevels(df$X)>24) stop("Select at most 24 categories")' : ''}
nc <- min(panels,${v.columns})
nr <- ceiling(panels/nc)
size <- ${v.scale}
previous_plot <- ggplot2::last_plot()
tryCatch({
${indent(rLayer(v), 2)}
g <- g + ggplot2::scale_${colored}_manual(values=stats::setNames(colors[seq_len(nlevels(df$G))],levels(df$G))) +
  ggplot2::labs(x=${xl(v)},y=${yl(v)},${colored}=${q(v.group)},title=${v.title.trim() ? q(v.title.trim()) : 'NULL'}) +
  ggplot2::theme_classic(base_size=12*size) +
  ggplot2::theme(legend.position=${v.group ? '"right"' : '"none"'},plot.title=ggplot2::element_text(face="bold"),
    strip.background=ggplot2::element_blank(),strip.text=ggplot2::element_text(face="bold",hjust=0),
    panel.grid.major.${v.flip && categorical(v) ? 'x' : 'y'}=${v.grid ? 'ggplot2::element_line(colour="#dce5e2",linewidth=.32)' : 'ggplot2::element_blank()'})
${v.facet ? 'g <- g + ggplot2::facet_wrap(~F,ncol=nc,scales="fixed")' : ''}
${v.flip && categorical(v) ? 'g <- g + ggplot2::coord_flip()' : categorical(v) ? 'if(nlevels(df$X)>4) g <- g+ggplot2::theme(axis.text.x=ggplot2::element_text(angle=28,hjust=1))' : ''}
${
  v.save
    ? `out <- tempfile(pattern="dawn-figure-",tmpdir=getwd(),fileext=".png")
# Reserve an unused name exclusively. Never replace an existing image.
close(file(out,open="wbx"))
grDevices::png(out,width=if(nc==1) 6.4 else 4*nc,height=if(nr==1) 4.4 else 3.35*nr,units="in",res=300)
dev <- grDevices::dev.cur()
tryCatch(print(g),finally=grDevices::dev.off(dev))
message("Saved ",out)`
    : ''
}
if (interactive() || "IRkernel" %in% loadedNamespaces() || grDevices::dev.cur()>1) {
  print(g)
}${v.save ? '' : ' else message("Preview requires a graphics device. Enable PNG export to save from the command line.")'}
},finally=ggplot2::set_last_plot(previous_plot))`
}
