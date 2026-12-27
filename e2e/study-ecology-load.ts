// Opt-in paired DAWN kernel workloads. Use vegan's installed community data,
// never project observations. The fixture owns the scratch directory.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

type Run = (language: 'R' | 'python', code: string) => Promise<unknown>
type Job = {
  phase: string
  language: 'R' | 'python'
  start: number
  end: number
  ms: number
  cpu: number
  checksum: string
  rpcMs: number
}

export function ecologyLoad(workspace: string, run: Run) {
  const jobs: Job[] = []
  const filename = (name: string) => join(workspace, 'perf-' + name)
  const csv = JSON.stringify(filename('mite.csv'))
  const setupR = `suppressPackageStartupMessages(library(vegan))
data(mite, package="vegan")
data(mite.env, package="vegan")
stopifnot(nrow(mite)==70, ncol(mite)==35, identical(rownames(mite),rownames(mite.env)))
write.csv(cbind(mite.env[,1:2],mite),${csv}, row.names=FALSE)
bench_perm <- function(n, times, result) {
 stopifnot(perf_check==50005000)
 start <- as.numeric(Sys.time())
 t <- proc.time()
 z <- vapply(seq_len(n),function(i) {
   set.seed(7320+i)
   idx <- sample.int(nrow(mite),60)
   mat <- mite[idx,]
   env <- mite.env[idx,]
   a <- adonis2(mat ~ SubsDens + WatrCont, data=env, permutations=5999, method="bray")
   c(a$R2[1],a$F[1],a$\`Pr(>F)\`[1])
 },numeric(3))
 cpu <- sum((proc.time()-t)[1:2])
 end <- as.numeric(Sys.time())
 stopifnot(all(is.finite(z)))
 writeLines(sprintf("%.6f %.6f %.6f",start,end,cpu), times)
 writeLines(sprintf("%.10f",as.vector(z)),result)
}`
  const parallel = process.env.DAWN_STUDY_PERF_PYTHON === 'mantel'
  const setupPy = parallel
    ? `import numpy as np
bench_data = np.genfromtxt(${csv},delimiter=",",skip_header=1)
assert bench_data.shape == (70,37)
from concurrent.futures import ThreadPoolExecutor
from scipy.spatial.distance import pdist, squareform
import time, numpy as np
def norm(x):
    z=x-x.mean()
    return z/np.sqrt((z*z).sum())
env=bench_data[:,:2]
e=norm(pdist((env-env.mean(0))/env.std(0)))
comm=norm(pdist(bench_data[:,2:],metric="braycurtis"))
dist=squareform(comm)
u,v=np.triu_indices(len(dist),1)
observed=(e*comm).sum()
def block(i):
    rng=np.random.default_rng(720+i)
    out=[]
    for _ in range(8):
        p=rng.permuted(np.broadcast_to(np.arange(len(dist)),(128,len(dist))),axis=1)
        r=(dist[p[:,u],p[:,v]]*e).sum(axis=1)
        out.append([np.count_nonzero(r>=observed), r.sum(), (r*r).sum()])
    return np.sum(out,axis=0)
def bench_mantel(n,times,result):
    assert perf_check==50005000
    start,cpu=time.time(),time.process_time()
    with ThreadPoolExecutor(max_workers=6) as workers:
        scores=np.array(list(workers.map(block,range(n))))
    end,cpu=time.time(),time.process_time()-cpu
    assert np.isfinite(scores).all()
    with open(times,'w') as f:
        f.write(f"{start:.6f} {end:.6f} {cpu:.6f}")
    np.savetxt(result,np.r_[observed,(1+scores[:,0].sum())/(n*1024+1),scores.ravel()],fmt="%.10f")`
    : `import time, math, numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import KFold
bench_data = np.genfromtxt(${csv},delimiter=",",skip_header=1)
assert bench_data.shape == (70,37)
def bench_rf(n,times,result):
    assert perf_check==50005000
    start,cpu=time.time(),time.process_time()
    a=bench_data
    scores=[]
    for i in range(n):
        for j,(tr,te) in enumerate(KFold(n_splits=5,shuffle=True,random_state=310+i).split(a)):
            forest=RandomForestRegressor(n_estimators=220, min_samples_leaf=2, max_features=0.5, random_state=7+5*i+j,n_jobs=3)
            forest.fit(a[tr,2:],a[tr,1])
            scores.append(np.sqrt(np.mean((forest.predict(a[te,2:])-a[te,1])**2)))
    end,cpu=time.time(),time.process_time()-cpu
    assert np.isfinite(scores).all()
    with open(times,'w') as f:
        f.write(f"{start:.6f} {end:.6f} {cpu:.6f}")
    np.savetxt(result,scores,fmt="%.8f")`
  async function job(language: 'R' | 'python', phase: string, n: number) {
    const path = filename(phase + '-' + language)
    const cmd =
      (language === 'R' ? 'bench_perm' : parallel ? 'bench_mantel' : 'bench_rf') +
      '(' +
      n +
      ',' +
      JSON.stringify(path + '.clock') +
      ',' +
      JSON.stringify(path + '.out') +
      ')'
    const t = performance.now()
    await run(language, cmd)
    const rpcMs = performance.now() - t
    const [start, end, cpu] = readFileSync(path + '.clock', 'utf8')
      .trim()
      .split(/\s+/)
      .map((s) => Math.round(Number(s) * 1000))
    const rows = readFileSync(path + '.out', 'utf8')
      .trim()
      .split(/\r?\n/)
    if (
      !start ||
      !end ||
      !cpu ||
      start >= end ||
      rows.length !== (language === 'R' ? n * 3 : parallel ? 2 + 3 * n : 5 * n) ||
      rows.some((x) => !Number.isFinite(+x))
    )
      throw Error('Invalid kernel timing or result')
    jobs.push({
      phase,
      language,
      start,
      end,
      ms: end - start,
      cpu,
      rpcMs,
      checksum: createHash('sha256').update(rows.join('\n')).digest('hex'),
    })
  }
  return {
    jobs,
    async warm() {
      await run('R', setupR)
      await run('python', setupPy)
      await Promise.all([job('R', 'warm', 1), job('python', 'warm', 1)])
    },
    async pair(phase: 'import' | 'deep') {
      await Promise.all([
        job('R', phase, phase === 'import' ? 110 : 70),
        job('python', phase, parallel ? (phase === 'import' ? 4800 : 5100) : phase === 'import' ? 22 : 26),
      ])
      const [a, b] = jobs.filter((x) => x.phase === phase)
      if (!a || !b || Math.max(a.start, b.start) >= Math.min(a.end, b.end)) throw Error('No simultaneous work')
    },
  }
}
