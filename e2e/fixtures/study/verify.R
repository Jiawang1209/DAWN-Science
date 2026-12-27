# Run in the directory containing the saved outputs from the desktop experiment.
local({
 get_one <- function(pattern) {
   paths <- list.files(pattern=pattern)
   stopifnot(length(paths)==1)
   read.csv(paths, check.names=FALSE)
 }
 x <- get_one("^dawn-diversity-.*[.]csv$")
 rf <- get_one("^dawn-forest-.*[.]csv$")
 data("mite", package="vegan");data("mite.env", package="vegan");data("mite.xy",package="vegan")
 stopifnot(nrow(x)==70,nrow(rf)==70,identical(rf$input_row,seq_len(nrow(mite))))
 sp <- grep("^sp_",names(x))
 stopifnot(length(sp)==35,all(as.matrix(x[,sp])==as.matrix(mite)))
 stopifnot(all(x$SubsDens==mite.env$SubsDens), all(x$WatrCont==mite.env$WatrCont),
           all(x$Topo==mite.env$Topo), all(x$Shrub==mite.env$Shrub),
           all(x$Band==sprintf("B%02d",floor(mite.xy$y))))
 h <- vegan::diversity(mite,"shannon")
 s <- vegan::specnumber(mite)
 expected <- data.frame(Shannon=h, Richness=s, Simpson_1mD=vegan::diversity(mite,"simpson"),
    InvSimpson=vegan::diversity(mite,"invsimpson"), Pielou=h/log(s))
 delta <- abs(as.matrix(expected)-as.matrix(x[,names(expected)]))
 print(apply(delta,2,max));stopifnot(max(delta)<1e-12,max(abs(h-rf$observed))<1e-12)
 split_check <- table(x$Band,rf$fold)
 print(split_check)
 stopifnot(nrow(split_check)==10,ncol(split_check)==10, all(rowSums(split_check>0)==1),all(colSums(split_check>0)==1))
 err <- rf$prediction_oof - h
 print(c(n=nrow(x),values_checked=length(delta),mean_H=mean(h),OOF_RMSE=sqrt(mean(err^2)),OOF_R2=1-sum(err^2)/sum((h-mean(h))^2)),digits=14)
 R <- do.call(rbind, lapply(split(x,x$Topo),function(g) {
  fit <- stats::lm(Shannon ~ WatrCont, g)
  data.frame(n=nrow(g),intercept=unname(coef(fit)[1]),slope=unname(coef(fit)[2]))}))
 print(R,digits=12)
 M <- do.call(rbind,lapply(split(x,list(x$Topo,x$Shrub), drop=TRUE),function(g) {
  data.frame(Topo=g$Topo[1],Shrub=g$Shrub[1],n=nrow(g),mean=mean(g$Shannon),SE=sd(g$Shannon)/sqrt(nrow(g)))}))
 print(M,digits=12)
 stopifnot(nrow(R)==2,nrow(M)==5,sum(M$n)==70)
 # Cross-check what the plotting scripts actually printed (rounded R output).
 if (file.exists("kernel.txt")) {
   log <- readLines("kernel.txt",warn=FALSE)
   for (g in rownames(R)) {
     line <- grep(paste("OLS",g,"All"),log,value=TRUE)
     stopifnot(length(line)==1)
     numbers <- scan(text=sub("^.*slope: ","",line),quiet=TRUE)
     stopifnot(length(numbers)==3,max(abs(numbers-unlist(R[g,])))<1e-10)
   }
   for (i in seq_len(nrow(M))) {
     line <- grep(paste0("[ ]+",M$Shrub[i]," +",M$Topo[i]," +All +"), log, value=TRUE)
     stopifnot(length(line)==1)
     nums <- scan(text=sub("^.*All +","",line),quiet=TRUE)
     stopifnot(length(nums)==3,nums[2]==M$n[i],abs(nums[1]-M$mean[i])<1e-6,abs(nums[3]-M$SE[i])<1e-7)
   }
   print("Checked both slopes, both intercepts, all five counts, means and standard errors.")
 }
 write.csv(R,"check-regression.csv")
 write.csv(M,"check-means.csv",row.names=FALSE)
})
