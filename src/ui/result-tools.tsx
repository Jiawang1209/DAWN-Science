import { useMemo, useState } from "react"
import type { Cell } from "../protocol/notebook-cells.js"
import { checkText, withinTolerance, rowDifference, outputText } from "./result-check.js"
import { t } from "./i18n/index.js"
import { Button } from "./primitives.js"

export function ResultCheck({ text, cell, close }: { text: string; cell: Cell; close: () => void }) {
  const report = useMemo(() => checkText(text, cell.language), [text, cell.language])
  const [expected, setExpected] = useState("")
  const [tolerance, setTolerance] = useState("0")
  const [rows, setRows] = useState("")
  const delta = report.kind === "table" ? rowDifference(report.rows, rows) : undefined
  const printed = cell.language === "R" ? text.trim().replace(/^\[1\]\s+/, "") : text.trim()
  const pass = report.kind === "number" ? withinTolerance(printed, expected, tolerance) : undefined
  return (
    <section className="result-inspector" aria-label={t("核对本次输出")}>
      <div className="science-diagnostic">
        <strong>
          {t("核对本次输出")} · #{cell.n}
        </strong>
        <Button size="sm" variant="ghost" aria-label={t("关闭结果工具")} onClick={close}>
          ×
        </Button>
      </div>
      {cell.outputs.some(({ output: o }) => o.kind === "stream" && o.stream === "stderr" && o.text.trim()) && (
        <div role="status">{t("本次执行有标准错误输出，请同时核对警告。")}</div>
      )}
      {cell.outputs.filter((item) => outputText(item)).length > 1 && (
        <div className="hint">{t("同次执行包含多段文本，以下仅核对此段。")}</div>
      )}
      {report.kind === "number" ? (
        <>
          <div className="science-diagnostic">
            <span>
              {t("当前输出值")} {printed}
            </span>
            <label>
              {t("期望数值")}{" "}
              <input
                className="control"
                value={expected}
                onChange={(event) => setExpected(event.target.value)}
              />
            </label>
            <label>
              {t("绝对容差")}{" "}
              <input
                className="control"
                value={tolerance}
                onChange={(event) => setTolerance(event.target.value)}
              />
            </label>
          </div>
          {expected && (
            <strong role="status">
              {pass === undefined
                ? t("填写有限数值，容差不能为负")
                : pass
                  ? t("数值符合预期")
                  : t("数值超出预期")}
            </strong>
          )}
        </>
      ) : report.kind === "table" ? (
        <>
          <div className="science-diagnostic">
            <span>
              {t("数据行数")} {report.rows}
            </span>
            <span>
              {t("缺失标记")} {report.missing}
            </span>
            <span>
              {t("非有限值")} {report.nonfinite}
            </span>
            <span>
              {t("重复数据行")} {report.duplicates}
            </span>
            <span>
              {t("行宽异常")} {report.malformed}
            </span>
          </div>
          {!report.malformed && (
            <>
              <div className="science-diagnostic">
                <label>
                  {t("期望行数")}{" "}
                  <input
                    className="control"
                    inputMode="numeric"
                    value={rows}
                    onChange={(e) => setRows(e.target.value)}
                  />
                </label>
                {rows && (
                  <strong role="status">
                    {delta === undefined
                      ? t("请填写非负整数")
                      : delta === 0
                        ? t("行数符合预期")
                        : t("行数差异") + " " + (delta > 0 ? "+" : "") + delta}
                  </strong>
                )}
              </div>
              <details>
                <summary>{t("逐列检查")}</summary>
                <div className="research-columns">
                  <table>
                    <thead>
                      <tr>
                        <th>{t("列名")}</th>
                        <th>{t("缺失标记")}</th>
                        <th>{t("非有限值")}</th>
                        <th>{t("数值范围")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.columns.map((c) => (
                        <tr key={c.name}>
                          <td>{c.name}</td>
                          <td>{c.missing}</td>
                          <td>{c.nonfinite}</td>
                          <td>{c.range?.join(" … ") ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </>
      ) : report.kind === "nonfinite" ? (
        t("非有限值")
      ) : report.kind === "missing" ? (
        t("缺失标记")
      ) : report.kind === "unknown" ? (
        t("仅支持单个数值或带表头的简单 CSV、TSV。")
      ) : (
        t("无法完整核对这条输出")
      )}
      <div className="hint">{t("仅核对当前输出，不能证明研究结论正确。")}</div>
    </section>
  )
}
