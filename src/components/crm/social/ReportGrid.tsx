import { useState } from "react";
import { Button } from "@/components/ui/button";
type Row = Record<string, string | number | null>;
const label = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2");
function cell(value: Row[string] | undefined) {
  const raw = String(value ?? "");
  const safe = typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export const reportCsv = (keys: string[], rows: Row[]) =>
  "\uFEFF" +
  [
    keys.map((k) => cell(label(k))).join(","),
    ...rows.map((r) => keys.map((k) => cell(r[k])).join(",")),
  ].join("\r\n");
function download(keys: string[], rows: Row[]) {
  const url = URL.createObjectURL(
    new Blob([reportCsv(keys, rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "IHE-report-" + new Date().toISOString().slice(0, 10) + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function ReportGrid({
  rows,
  title,
  expanded = false,
}: {
  rows: Row[];
  title: string;
  expanded?: boolean;
}) {
  const [query, search] = useState("");
  const [sort, order] = useState({ key: "", desc: false });
  const [page, go] = useState(0);
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const term = query.trim().toLocaleLowerCase();
  const matches = rows.filter(
    (r) =>
      !term ||
      Object.values(r).some((v) =>
        String(v ?? "")
          .toLocaleLowerCase()
          .includes(term),
      ),
  );
  const col = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });
  if (sort.key)
    matches.sort((a, b) => {
      const x = a[sort.key],
        y = b[sort.key];
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      const delta =
        Number.isFinite(Number(x)) && Number.isFinite(Number(y))
          ? Number(x) - Number(y)
          : col.compare(String(x), String(y));
      return sort.desc ? -delta : delta;
    });
  const pages = Math.max(1, Math.ceil(matches.length / 20)),
    current = Math.min(page, pages - 1);
  const shown = matches.slice(current * 20, current * 20 + 20);
  const top = matches
    .filter((r) => r["reel"] && r["views"] != null)
    .sort((a, b) => Number(b["views"]) - Number(a["views"]))[0];
  return (
    <details open={expanded || undefined} className="min-w-0 rounded-xl border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {title} ({rows.length})
      </summary>
      {!rows.length ? (
        <p className="mt-3">No matching records yet.</p>
      ) : (
        <>
          <div className="my-3 flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                go(0);
              }}
              className="min-w-0 flex-1 rounded-lg border bg-background p-2"
              placeholder="Search this report"
              aria-label={"Search " + title}
            />
            <Button
              type="button"
              variant="outline"
              disabled={!matches.length}
              onClick={() => download(keys, matches)}
            >
              Export CSV ({matches.length})
            </Button>
          </div>
          {top && (
            <p className="mb-3 rounded-lg bg-secondary p-3">
              Most viewed · <b>{top["reel"]}</b> · {top["views"]} views · {top["employee"]}
            </p>
          )}
          {!matches.length ? (
            <p>No matching records.</p>
          ) : (
            <>
              <div className="overflow-auto max-h-[60vh]">
                <table className="w-full text-left">
                  <thead className="sticky top-0 bg-secondary">
                    <tr>
                      {keys.map((k) => (
                        <th
                          key={k}
                          scope="col"
                          aria-sort={
                            sort.key === k ? (sort.desc ? "descending" : "ascending") : "none"
                          }
                        >
                          <button
                            type="button"
                            className="whitespace-nowrap p-3 capitalize"
                            onClick={() => {
                              order({ key: k, desc: sort.key === k && !sort.desc });
                              go(0);
                            }}
                          >
                            {label(k)} {sort.key === k ? (sort.desc ? "↓" : "↑") : "↕"}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r, i) => (
                      <tr key={i} className="border-t even:bg-secondary/25">
                        {keys.map((k) => (
                          <td key={k} className="max-w-xs break-words p-3 tabular-nums">
                            {r[k] ?? "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pages > 1 && (
                <div className="mt-3 flex items-center justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!current}
                    onClick={() => go(current - 1)}
                  >
                    Previous
                  </Button>
                  <span>
                    {current + 1} / {pages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={current + 1 >= pages}
                    onClick={() => go(current + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </details>
  );
}
