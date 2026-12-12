import { useEffect, useMemo, useState } from "react"
import type { WorkbenchClient } from "./client.js"
import { note } from "./state/connection.js"
import type { 更新回执, 更新动作 } from "./update-panel.js"

export function useAppUpdates(client: WorkbenchClient, ready: boolean) {
  /* ── 应用内更新（2026-09-06，规格 `2026-09-06-应用内更新-design.md`）── */

  const [更新回执, 设更新回执] = useState<更新回执 | undefined>(undefined)
  const [更新查着, 设更新查着] = useState(false)
  /**
   * **开应用先读缓存**（不联网），侧栏那一行立刻画得出来；
   * **5 秒后才去查**——查更新不许挤在启动路径上，那条路上已经有钥匙串与后端装配了。
   *
   * 节流（1 小时）与「启动时自动检查」那个开关都由后端说了算：
   * 界面只负责在这里敲一下门，policy 只有一份（规格 U2）。
   */
  useEffect(() => {
    if (!ready) return
    let 还在 = true
    client
      .get<更新回执>("getUpdateState", {})
      .then((r) => {
        if (还在) 设更新回执(r)
      })
      .catch(() => {
        // 这套壳里没装更新（无头 / 测试替身）——**不出声**：
        // 它不是用户要求的动作，界面上少一行而已
      })
    const 查更新 = () => {
      client
        .get<更新回执>("checkUpdate", {})
        .then((r) => {
          if (还在) 设更新回执(r)
        })
        .catch(() => {})
    }
    const 定时 = setTimeout(查更新, 5_000)
    const 周期 = setInterval(查更新, 60 * 60 * 1000)
    return () => {
      还在 = false
      clearTimeout(定时)
      clearInterval(周期)
    }
  }, [ready, client])

  const 更新动作 = useMemo<更新动作>(() => {
    const 收 = (p: Promise<更新回执>) => {
      p.then(设更新回执).catch((e) => note(e instanceof Error ? e.message : String(e)))
    }
    return {
      // 人亲手点的那次：**无视 1 小时节流**，失败也**必须出声**（规格 7.5）
      检查: () => {
        设更新查着(true)
        client
          .get<更新回执>("checkUpdate", { force: true })
          .then(设更新回执)
          .catch((e) => note(e instanceof Error ? e.message : String(e)))
          .finally(() => 设更新查着(false))
      },
      下载: () => 收(client.get<更新回执>("downloadUpdate", {})),
      取消: () => 收(client.get<更新回执>("cancelUpdate", {})),
      装: () => 收(client.get<更新回执>("applyUpdate", {})),
      忽略: (版本) => 收(client.get<更新回执>("setUpdatePrefs", { ignore: 版本 })),
      设自动: (开) => 收(client.get<更新回执>("setUpdatePrefs", { auto: 开 })),
      // 外链走 `window.open` → 主进程的 `setWindowOpenHandler` → `放外面开`
      // （只放 http(s)，e2e 里 `DAWN_NO_EXTERNAL` 只记账不弹浏览器）
      开链接: (url) => {
        window.open(url, "_blank", "noopener")
      },
    }
  }, [client])
  return { 更新回执, 设更新回执, 更新查着, 更新动作 }
}
