# Independent project observations from vegan. No values from the reference PDFs.
local({
  if (!requireNamespace("vegan", quietly=TRUE)) stop("Install vegan first.")
  data("mite", package="vegan")
  data("mite.env", package="vegan")
  data("mite.xy", package="vegan")
  stopifnot(identical(rownames(mite),rownames(mite.env)),identical(rownames(mite),rownames(mite.xy)),
    nrow(mite)==70, ncol(mite)==35)
  names(mite) <- paste0("sp_", names(mite))
  project <- data.frame(Core=sprintf("Core%02d",seq_len(nrow(mite))),mite.env,mite.xy,Band=sprintf("B%02d",floor(mite.xy$y)),mite,check.names=FALSE)
  if(file.exists("cores.csv"))stop("cores.csv exists. Keep the original or choose a new directory.")
  write.csv(project,"cores.csv",row.names=FALSE)
  print(table(project$Topo,project$Shrub))
  print(table(project$Topo,project$Substrate))
})
