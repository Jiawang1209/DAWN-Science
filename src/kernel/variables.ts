/**
 * 变量面板的内省（②-A · K5 · S14）。
 *
 * ## 它回答的问题
 *
 * *「人能看见 agent 在这个会话里造出了什么。」*
 * 一个持久会话跑久了，命名空间里有什么只有内核自己知道——
 * 而人和 agent 共用同一个会话，**看不见就等于要靠猜**。
 *
 * ## 三条纪律
 *
 * 1. **不弄脏 Console。** 走 `silent: true` + `user_expressions`
 *    （见 `channel.probe`），结果从 reply 回来，不经 iopub 广播。
 *    直接执行一段内省代码的话，用户会看见一堆自己没写过的代码在刷屏，
 *    **而面板每刷新一次就刷一次**。
 * 2. **预览必须显式标记是否被截断**（Rho `ObjectSummary.preview_truncated`）。
 *    一个被砍过的预览看起来和完整的一模一样——**那正是最坏的地方**。
 * 3. **不支持的语言明说不支持**，不返回空列表。
 *    空列表会被读成「这个会话里没有变量」，而实情是「我们没去问」。
 *    （Python 与 R 都支持了；别的语言仍走这条。）
 *
 * ## 为什么中间套一层 base64
 *
 * `user_expressions` 回来的是 **`repr()`**：直接返回 JSON 字符串的话，
 * 拿到的是带外层引号且内部全是转义的东西，在 JS 侧反解析很脆。
 * base64 的 repr 只有外层引号、没有转义——**用一层编码换掉一整类解析 bug**。
 */

/** 一个变量的摘要。字段照 Rho 的 `ObjectSummary` */
export interface VariableSummary {
  name: string
  /** 类型名。**内核自己说的**，不是我们猜的 */
  type: string
  /** 维度／长度。拿不到就没有这个字段——**缺就是缺** */
  dimensions?: string
  preview: string
  /** **预览被砍过**。看起来和完整的一模一样，所以必须显式标注 */
  previewTruncated: boolean
  members?: string[]
}

/** 预览的字符上界。**够看出是什么，不够刷屏** */
export const PREVIEW_MAX = 200

/**
 * Python 的内省表达式。**必须是单个表达式**——`user_expressions` 只吃表达式。
 *
 * 过滤掉的四类，各有理由：
 *   - `_` 开头：IPython 自己的历史变量（`_`, `__`, `_i1` …），不是用户造的
 *   - 可调用：函数与类不是「数据」，混进来会把真正的变量淹掉
 *   - 模块：`import numpy as np` 之后 `np` 不该出现在变量面板里
 *   - **IPython 的记账名**：`In` / `Out` / `exit` / `quit` / `get_ipython`。
 *     2026-08-10 由一条真 e2e 撞出来——面板上冒出一个预览是
 *     `['', "print(...)", "raise ..."]` 的东西，**那是 `In`，
 *     装着用户执行过的每一行代码**。它不是变量，是历史，
 *     而且长得足以把真正的变量挤出视野。
 */
const PYTHON_PROBE = `__import__('base64').b64encode(__import__('json').dumps([
  {
    'name': _k,
    'type': type(_v).__name__,
    'dimensions': (str(getattr(_v, 'shape', None)) if hasattr(_v, 'shape')
                   else (str(len(_v)) if hasattr(_v, '__len__') else None)),
    'preview': repr(_v)[:${PREVIEW_MAX}],
    'previewTruncated': len(repr(_v)) > ${PREVIEW_MAX},
  }
  for _k, _v in list(globals().items())
  if not _k.startswith('_')
  and _k not in ('In', 'Out', 'exit', 'quit', 'get_ipython')
  and not callable(_v)
  and type(_v).__name__ != 'module'
], default=str).encode('utf-8')).decode('ascii')`.replace(/\n\s*/g, " ")

/**
 * R 的内省表达式。
 *
 * ## 为什么不是 JSON
 *
 * `jsonlite` **不是 base R 的一部分**——假定它装了就是在猜用户的环境。
 * 而在 base R 里手搓 JSON（转义引号、反斜杠、换行）风险大于收益。
 *
 * 所以走**十六进制 + 分隔符**：`charToRaw` 是 base R 自带的，
 * 而**十六进制之后任何字节都安全**——预览里出现引号、反斜杠、换行
 * 都不会破坏解析。**用一层编码换掉一整类转义 bug**，
 * 与 Python 那边用 base64 是同一个理由。
 *
 * 分隔符用 `\u001f`（字段）与 `\u001e`（记录）：它们是 ASCII 里专门
 * 干这个的控制字符，而且**编码之后根本不会与内容冲突**。
 *
 * 预览取 `str()` 的输出——它是 R 里「一眼看出这是什么」的标准做法，
 * 比 `print()` 紧凑得多。
 */
const R_PROBE = `paste(sprintf("%02x", as.integer(charToRaw(paste(vapply(
  Filter(function(.n) !is.function(get(.n, envir = globalenv())) && substr(.n, 1, 1) != ".",
         ls(envir = globalenv())),
  function(.n) {
    .v <- get(.n, envir = globalenv())
    .p <- paste(utils::capture.output(utils::str(.v, max.level = 0, give.attr = FALSE)), collapse = " ")
    paste(.n, class(.v)[1],
          if (is.null(dim(.v))) as.character(length(.v)) else paste(dim(.v), collapse = "x"),
          substr(.p, 1, ${PREVIEW_MAX}), as.character(nchar(.p) > ${PREVIEW_MAX}), sep = "\u001f")
  }, character(1)), collapse = "\u001e")))), collapse = "")`
/**
 * **不要把换行压成空格。**
 *
 * 2026-08-10 踩过：拿一个「换行加空白 → 单空格」的正则去压它，会让
 * `.v <- get(...)` 与 `.p <- paste(...)` 挤在一行、中间没有分隔符，
 * R 当场 `unexpected symbol`。**R 的 `code` 本来就允许多行**——
 * 压行省的那点字节，换来的是一个只在运行时才暴露的语法错误。
 */

/**
 * 解析 R 那边的十六进制记录。
 *
 * **解析不出来返回 undefined**，与 Python 那条同一条纪律：
 * 「没解析出来」与「这个会话里没有变量」是两回事。
 */
export function parseRVariables(raw: string | undefined): VariableSummary[] | undefined {
  if (!raw) return undefined
  // IRkernel 回来的可能是 `[1] "abc"` 或 `'abc'`——把十六进制串抠出来即可
  const hex = /[0-9a-f]{2,}/i.exec(raw.replace(/\s+/g, ""))?.[0]
  if (!hex || hex.length % 2 !== 0) {
    // **空命名空间是合法的**：R 的 paste 对空向量给空串，编码后也是空
    return /\[1\]\s*""|''|""/.test(raw) ? [] : undefined
  }
  let text: string
  try {
    text = Buffer.from(hex, "hex").toString("utf8")
  } catch {
    return undefined
  }
  if (text === "") return []
  const out: VariableSummary[] = []
  for (const rec of text.split("\u001e")) {
    const [name, type, dims, preview, truncated, members] = rec.split("\u001f")
    if (!name) continue
    out.push({
      name,
      type: type || "（内核没说类型）",
      ...(dims ? { dimensions: dims } : {}),
      preview: (preview ?? "").trim(),
      previewTruncated: truncated === "TRUE",
      ...(members ? { members: members.split("\u001d").slice(0, 500) } : {}),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * 这个语言怎么问。
 *
 * Python 与 R 各有一条（编码方式不同，理由见各自的说明）。
 * **别的语言如实回 `undefined`**，界面据此说「这个内核暂不支持」——
 * **不返回空列表**：那会被读成「没有变量」。
 */
export type VariableProbe=boolean|"inventory"|{symbol:string}
export function probeExpressionFor(language: string | undefined, editor: VariableProbe = false): string | undefined {
  const symbol = typeof editor==="object"?editor.symbol:undefined
  if (editor && language === "python") return pythonEditorProbe(editor==="inventory",symbol)
  if (editor && language === "R") return rEditorProbe(editor==="inventory",symbol)
  if (language === "python") return PYTHON_PROBE
  if (language === "R") return R_PROBE
  return undefined
}

/** 按语言挑解析器。**两种编码，两个解析器**——各自都简单，合成一个反而绕 */
export function parseVariablesFor(
  language: string | undefined,
  raw: string | undefined,
): VariableSummary[] | undefined {
  return language === "R" ? parseRVariables(raw) : parseVariables(raw)
}

/**
 * 解析内省结果。
 *
 * 输入是 `channel.probe` 给的 `text/plain`，也就是那个 base64 字符串的
 * **`repr()`**——外面裹着一对引号。
 *
 * **解析不出来就返回 undefined**，不返回空数组：
 * 「没解析出来」与「这个会话里没有变量」是两回事。
 */
export function parseVariables(raw: string | undefined): VariableSummary[] | undefined {
  if (!raw) return undefined
  // 去掉 repr 的外层引号（单引号或双引号都可能）
  const b64 = raw.trim().replace(/^['"]|['"]$/g, "")
  let json: string
  try {
    json = Buffer.from(b64, "base64").toString("utf8")
  } catch {
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed)) return undefined

  const out: VariableSummary[] = []
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue
    const r = item as Record<string, unknown>
    if (typeof r.name !== "string") continue
    out.push({
      name: r.name,
      type: typeof r.type === "string" ? r.type : "（内核没说类型）",
      // **null 就是「拿不到」**，不给这个字段，而不是给一个 "null"
      ...(typeof r.dimensions === "string" ? { dimensions: r.dimensions } : {}),
      preview: typeof r.preview === "string" ? r.preview : "",
      previewTruncated: r.previewTruncated === true,
      ...(Array.isArray(r.members) ? { members: r.members.filter((x): x is string => typeof x === "string").slice(0, 500) } : {}),
    })
  }
  // **按名字排**：面板里的顺序不该随内核内部的字典序抖动
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

// Fixed queries only. No user-supplied expression, dynamic import of project packages or full table repr.
const pythonEditorProbe = (inventory:boolean,symbol?:string) => `__import__('base64').b64encode(__import__('json').dumps([
  dict(name=k, type=type(v).__name__, dimensions=str(v.shape) if tab or arr else str(len(v)) if type(v) in (list,tuple,dict,set,str) else None,
    preview=p[:200], previewTruncated=len(p)>200, members=m)
  for k,v in ${symbol?'[(k,globals()[k]) for k in [bytes.fromhex("'+Buffer.from(symbol).toString('hex')+'").decode()] if k in globals()]':inventory?'list(globals().items())':'list(globals().items())[:400]'}
  ${inventory?"if type(v) is not __import__('types').ModuleType":''}
  if not k.startswith('_') and k not in ('In','Out','exit','quit','get_ipython')
  if not (k=='open' and type(v) is __import__('types').FunctionType and v.__code__.co_name=='_modified_open' and v.__module__ in ('io','IPython.core.interactiveshell'))
  for lib in [type(v).__module__.split('.')[0]]
  for tab in [type(v).__name__ in ('DataFrame','GeoDataFrame') and lib in ('pandas','geopandas')]
  for arr in [type(v).__name__ in ('ndarray','Series') and type(v).__module__.split('.')[0] in ('numpy','pandas')]
  for m in [[n[:128] for n in v.columns[:${inventory?12:300}] if type(n)==str] if tab else
    [n for n in vars(v) if not n.startswith('_')][:500] if type(v) is __import__('types').ModuleType else
    [n for n in __import__('itertools').islice(v,${inventory?12:300}) if type(n)==str] if type(v) is dict else []]
  for p in ['CRS '+str(v.crs)[:60]+', '+', '.join(m[:8]) if tab and lib=='geopandas' else
    ${inventory?"', '.join(m[:8]) if tab else":''}
    ', '.join(m[:8])+' | '+', '.join(str(x)[:24] for x in v.iloc[0,:4] if type(x) in (str,float,int,bool) or type(x).__module__=='numpy') if tab and len(v) else
    'dtype '+str(v.dtype)+' · '+str(v.nbytes)+' bytes' if arr and lib=='numpy' else
    'dims '+str(dict(v.sizes))[:140] if lib=='xarray' and type(v).__name__ in ('Dataset','DataArray') else
    'dimensions '+str(list(v.dimensions)[:8]) if lib=='netCDF4' and type(v).__name__=='Dataset' and v.isopen() else
    'axes '+str(len(v.axes)) if lib=='matplotlib' and type(v).__name__=='Figure' else
    'sklearn · '+', '.join(n+'='+str(x)[:30] for n,x in __import__('itertools').islice(vars(v).items(),30) if not n.startswith('_') and type(x) in (str,int,bool,float))[:201] if lib=='sklearn' and hasattr(v,'__dict__') else
    ', '.join(m[:12]) if m else
    ', '.join(str(x)[:30] if type(x) in (float,int,bool,str) else type(x).__name__ for x in v[:6]) if type(v) in (list,tuple) else str(v[:201]) if type(v)==str else str(v) if type(v) in (float,int,bool) else
    '('+', '.join(v.__code__.co_varnames[:v.__code__.co_argcount])+')' if type(v) is __import__('types').FunctionType else type(v).__name__]
]).encode()).decode()`.replace(/\n\s*/g, ' ')

const rEditorProbe = (inventory:boolean,symbol?:string) => String.raw`local({
  clean <- function(x) gsub("[[:cntrl:]]", " ", as.character(x))
  pack <- function(n,typ,dim,p,m) paste(clean(n),typ,dim,substr(clean(p),1,200),
    as.character(nchar(p)>200),paste(substr(clean(utils::head(m,${inventory?12:500})),1,128),collapse="\035"),sep="\037")
  rows <- vapply(${symbol?'rawToChar(as.raw(c('+Array.from(Buffer.from(symbol),x=>'0x'+x.toString(16)).join(',')+')))':inventory?'ls(globalenv())':'utils::head(ls(globalenv()),300)'}, function(n) tryCatch({
    if(grepl('[[:cntrl:]]',n) || bindingIsActive(n,globalenv())) return("")
    v <- get(n,globalenv(),inherits=FALSE)
    m <- if(is.data.frame(v) || is.list(v)) names(v) else NULL
    p <- if(is.function(v)) paste(deparse(args(v),nlines=1),collapse=" ") else
      if(inherits(v,"sf")) paste("sf",attr(v,"sf_column"),"EPSG",attr(v[[attr(v,"sf_column")]],"crs")$epsg) else
      if(inherits(v,"ggplot")) paste("ggplot · layers",length(v$layers)) else
      if(inherits(v,"SpatRaster") && "terra" %in% loadedNamespaces()) paste("layers",terra::nlyr(v),"resolution",paste(terra::res(v),collapse=" x ")) else
      if(inherits(v,"lm")) paste("n =",length(v$residuals)," · coefficients:",paste(utils::head(names(v$coefficients)),signif(utils::head(v$coefficients),4),collapse=", ")) else
      ${inventory?'if(is.data.frame(v)) paste(utils::head(m,8),collapse=", ") else':''}
      if(is.data.frame(v) && nrow(v)>0) paste(vapply(utils::head(m,6),function(col) {
        a <- v[[col]]
        paste0(col,"=",if(is.atomic(a) && !is.object(a)) substr(a[1],1,20) else class(a)[1])
      },character(1)),collapse=", ") else
      if(length(m)) paste(utils::head(m,12),collapse=", ") else
      if(is.atomic(v) && !is.object(v)) paste(utils::head(v,4),collapse=", ") else class(v)[1]
    pack(n,class(v)[1],if(is.null(dim(v))) length(v) else paste(dim(v),collapse="x"),p,m)
  },error=function(e) ""), character(1))
  pkgs <- if(${inventory||symbol?"TRUE":"FALSE"}) character() else utils::head(intersect(loadedNamespaces(),unique(c("ggplot2","dplyr","tidyr","terra","sf","data.table","readr","purrr",sub("^package:", "",grep("^package:",search(),value=TRUE))))),30)
  packages <- vapply(pkgs,function(n) pack(n,"package","","",getNamespaceExports(n)),character(1))
  paste(sprintf("%02x",as.integer(charToRaw(enc2utf8(paste(c(rows,packages),collapse="\036"))))),collapse="")
})`

// Encode the object key as bytes. A column name or variable name is never an expression.
export function tableExpression(language:string,name:string,offset=0,column=0){
 if(!Number.isSafeInteger(offset)||offset<0||offset>2_000_000_000)throw new RangeError('Invalid sample offset')
 if(!Number.isSafeInteger(column)||column<0||column>2_000_000_000)throw new RangeError('Invalid sample column')
 const last=column+20
 const end=offset+200
 const hex=Buffer.from(name).toString('hex')
 if(language==='python')return `__import__('base64').b64encode(__import__('json').dumps([
 dict(name='sample',type='table',preview=__import__('json').dumps(dict(
 paged=(frame is not None and spatial is None) or arr is not None,spatial=spatial,total=total,width=width,columns=cols,types=types,rows=[[value(x) for x in row] for row in rows]
 )))
 for v in [globals().get(bytes.fromhex('${hex}').decode())]
 for lib,typ in [(type(v).__module__.split('.')[0],type(v).__name__)]
 for value in [lambda x: None if x is None or type(x).__name__ in ('NAType','NaTType') or (type(x)==float and x!=x) else str(x)[:120] if type(x) in (int,bool,float,str) or type(x).__module__.split('.')[0] in ('numpy','pandas','datetime') else '<'+type(x).__name__+'>']
 for frame in [v.to_frame() if lib=='pandas' and typ=='Series' else v if lib in ('pandas','geopandas') and typ in ('DataFrame','GeoDataFrame') else None]
 for raster in [lib=='rasterio' and typ=='DatasetReader' and not v.closed and v.count>0]
 for spatial in [dict(kind='extent',crs=str(v.crs)[:80],boxes=[[float(x) if __import__('math').isfinite(x) else None for x in row] for row in v.geometry.iloc[:200].bounds.to_numpy()]) if lib=='geopandas' and typ=='GeoDataFrame' else dict(kind='raster',crs=str(v.crs)[:80],boxes=[]) if raster else None]
 for arr in [(v[:,None] if v.ndim==1 else v if v.ndim==2 else None) if lib=='numpy' and typ=='ndarray' else None]
 for entries in [v if type(v) in (dict,list,tuple) else vars(v) if lib=='sklearn' and hasattr(v,'__dict__') else None]
 for total,width,cols,types,rows in (
 [(v.height,v.width,[str(i) for i in range(grid.shape[1])],[str(grid.dtype)]*grid.shape[1],grid.tolist()) for grid in [v.read(1,out_shape=(min(v.height,32),min(v.width,20)),masked=True)]] if raster else
 [(len(frame),len(frame.columns),[str(c)[:100] for c in d.columns],[str(t)[:60] for t in d.dtypes],d.itertuples(index=False,name=None)) for d in [frame.iloc[${offset}:${end},${column}:${last}]]] if frame is not None else
 [(arr.shape[0],arr.shape[1],[str(i) for i in range(${column},min(arr.shape[1],${last}))],[str(arr.dtype)]*max(0,min(arr.shape[1]-${column},20)),arr[${offset}:${end},${column}:${last}].tolist())] if arr is not None else
 [(len(entries),3,['Key','Type','Value'],['','',''],[(value(k),type(x).__name__,x) for k,x in __import__('itertools').islice(entries.items() if type(entries) is dict else enumerate(entries),200)])] if entries is not None else []
 )
 ]).encode()).decode()`.replace(/\n\s*/g,' ')
 return String.raw`local({
 key <- rawToChar(as.raw(c(${Array.from(Buffer.from(name),x=>'0x'+x.toString(16)).join(',')})))
 Encoding(key) <- "UTF-8"
 if (!exists(key,globalenv(),inherits=FALSE) || bindingIsActive(key,globalenv())) return("")
 v <- get(key,globalenv(),inherits=FALSE)
 total <- width <- NULL
 spatial <- NULL
 if(inherits(v,'sf') && 'sf' %in% loadedNamespaces()){
   g <- sf::st_geometry(v)
   boxes <- lapply(seq_len(min(length(g),200)),function(i)unname(as.numeric(sf::st_bbox(g[[i]]))))
   crs <- sf::st_crs(v)$input
   spatial <- list(kind=jsonlite::unbox('extent'),boxes=boxes,crs=jsonlite::unbox(if(is.na(crs)) '' else substr(crs,1,80)))
 } else if(inherits(v,'SpatRaster') && 'terra' %in% loadedNamespaces()){
   layer <- v[[1]]
   total <- terra::nrow(layer); width <- terra::ncol(layer)
   ri <- round(seq(1,total,length.out=min(32,total)))
   ci <- round(seq(1,width,length.out=min(20,width)))
   cells <- as.vector(outer(ri-1,ci,function(r,c)r*width+c))
   vals <- terra::extract(layer,cells)[[1]]
   spatial <- list(kind=jsonlite::unbox('raster'),boxes=list(),crs=jsonlite::unbox(substr(terra::crs(layer,proj=TRUE),1,80)))
   v <- matrix(vals,nrow=length(ri))
 }
 paged <- is.null(spatial) && (is.data.frame(v) || is.matrix(v))
 start <- if(paged) ${offset} else 0
 first <- if(paged) ${column} else 0
 if(is.matrix(v)){
   if(is.null(total)) total <- nrow(v)
   if(is.null(width)) width <- ncol(v)
   v <- as.data.frame(v[start+seq_len(max(0,min(200,nrow(v)-start))),first+seq_len(max(0,min(20,ncol(v)-first))),drop=FALSE])
   first <- 0
   start <- 0
 } else if(inherits(v,"lm")){
   beta <- v$coefficients
   total <- length(beta)
   ix <- seq_len(min(200,total))
   v <- data.frame(Term=names(beta)[ix], Estimate=unname(beta[ix]))
 } else if(is.list(v) && !is.data.frame(v)){
   total <- length(v)
   ix <- seq_len(min(200,total))
   v <- data.frame(Key=if(is.null(names(v))) ix else names(v)[ix],
     Type=vapply(ix,function(i)class(v[[i]])[1],character(1)),
     Value=vapply(ix,function(i){
       x <- v[[i]]
       if(is.atomic(x)&&!is.object(x)&&length(x)==1)as.character(x) else paste0("<",class(x)[1],">")
     },character(1)))
 }
 if (!is.data.frame(v)) return("")
 if(is.null(total)) total <- nrow(v)
 if(is.null(width)) width <- ncol(v)
 ix <- start+seq_len(max(0,min(nrow(v)-start,200)))
 jx <- first+seq_len(max(0,min(ncol(v)-first,20)))
 types <- vapply(jx,function(j) class(v[[j]])[1],character(1))
 cols <- lapply(jx,function(j){
   col <- v[[j]]
   if(is.list(col) || is.matrix(col)) return(rep(paste0("<",class(col)[1],">"),length(ix)))
   y <- col[ix]; a <- substr(as.character(y),1,120); a[is.na(y)] <- NA_character_;a
 })
 rows <- lapply(seq_along(ix),function(i)unname(vapply(cols,function(x)x[i],character(1))))
 payload <- jsonlite::toJSON(list(paged=jsonlite::unbox(paged),spatial=spatial,total=jsonlite::unbox(total),width=jsonlite::unbox(width),columns=substr(names(v)[jx],1,100),types=types,rows=rows),na="null",null="null",digits=12)
 rec <- paste("sample","table","",payload,"FALSE",sep="\037")
 paste(sprintf("%02x",as.integer(charToRaw(enc2utf8(rec)))),collapse="")
})`
}
