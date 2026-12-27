import { campaignCsv } from "./report-export";
import { deliverFile } from "@/lib/crm/file-download";
import { onError } from "../shared";
import {
  DirectCampaign,
  ManageCampaign,
  OutsideControls,
  type CampaignContext,
} from "./CampaignActions";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AdReport } from "@/lib/crm/social-ads";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { adsApi } from "@/lib/crm/social-ads";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, ChartNoAxesCombined, RefreshCw } from "lucide-react";
import {
  adProviderName,
  adStatus,
  clickRate,
  costPerLead,
  figure,
  money,
  optionalFigure,
  returnOnSpend,
} from "./ads-text";

/** Marketing report: what the launched ad campaigns spent and brought in over the chosen days (India time). */
function range(days: number) {
  const today = Date.now() + 330 * 60000;
  const iso = (offset: number) => new Date(today - offset * 86400000).toISOString().slice(0, 10);
  return { from: iso(days - 1), to: iso(0) };
}

export function AdsReport({
  board,
  onOpen,
  onCampaigns,
}: CampaignContext & { onCampaigns: () => void }) {
  const [{ from, to }, setDates] = useState(() => range(30));
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState("");
  const [status, setStatus] = useState("");
  const [order, setOrder] = useState("");
  const valid = Boolean(from && to && from <= to);
  const report = useQuery({
    queryKey: ["ads-report", from, to],
    queryFn: () => adsApi.report({ from, to }),
    enabled: valid,
  });
  const data = valid ? report.data : undefined;
  const rows = (data?.campaigns ?? []).filter(
    (c) =>
      (!platform || c.provider === platform) &&
      (!status || c.status === status) &&
      [c.name, c.account, c.assignee].some((v) =>
        v?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  if (order === "spend")
    rows.sort((a, b) => a.currency.localeCompare(b.currency) || b.spend - a.spend);
  if (order === "leads") rows.sort((a, b) => b.leads - a.leads);
  if (order === "name") rows.sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className="grid min-w-0 gap-4" aria-label="Ad campaign figures">
      <div className="panel grid min-w-0 gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold">Campaign performance</h3>
            <p className="text-sm text-muted-foreground">Meta Ads &amp; Google Ads · India time</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={onCampaigns}>
              Ad campaigns <ArrowUpRight className="size-4" />
            </Button>
            <DirectCampaign board={board} onOpen={onOpen} />
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 border-t pt-4">
          <div className="flex flex-wrap gap-1.5">
            {[1, 7, 30].map((days) => {
              const dates = range(days);
              const active = from === dates.from && to === dates.to;
              return (
                <Button
                  key={days}
                  size="sm"
                  variant={active ? "default" : "outline"}
                  aria-pressed={active}
                  onClick={() => setDates(range(days))}
                >
                  {days === 1 ? "Today" : "Last " + days + " days"}
                </Button>
              );
            })}
          </div>
          <div className="grid w-full min-w-0 grid-cols-2 items-end gap-2 sm:w-auto sm:grid-cols-[10rem_10rem_auto]">
            <label className="grid min-w-0 gap-1 text-xs font-medium">
              From
              <Input
                className="min-w-0 w-full"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setDates({ from: e.target.value, to })}
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-medium">
              To
              <Input
                className="min-w-0 w-full"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => setDates({ from, to: e.target.value })}
              />
            </label>
            <Button
              variant="outline"
              className="col-span-2 sm:col-span-1"
              disabled={!valid || report.isFetching}
              onClick={() => void report.refetch()}
            >
              <RefreshCw className={report.isFetching ? "size-4 animate-spin" : "size-4"} />
              Refresh
            </Button>
          </div>
        </div>
      </div>
      {!valid && (
        <p role="alert" className="text-sm text-destructive">
          Choose both dates with From on or before To.
        </p>
      )}
      {report.isError && (
        <p role="alert" className="text-sm text-destructive">
          {report.error.message}
        </p>
      )}
      {report.isPending && valid && (
        <p className="text-sm text-muted-foreground">Loading ad figures…</p>
      )}
      {data && !data.ready && (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Ad campaigns are not set up on the server yet.
        </p>
      )}
      {data?.ready && data.campaigns.length === 0 && (
        <div className="grid min-w-0 gap-4">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {["Campaigns", "Ad spend", "CRM leads", "Cost per lead"].map((label, i) => (
              <div
                key={label}
                className={
                  [
                    "border-t-primary bg-rose-500/5",
                    "border-t-amber-500 bg-amber-500/5",
                    "border-t-teal-500 bg-teal-500/5",
                    "border-t-indigo-400 bg-indigo-500/5",
                  ][i] + " rounded-xl border border-t-[3px] p-4"
                }
              >
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-2 text-2xl font-semibold">{i === 0 ? "0" : "—"}</dd>
              </div>
            ))}
          </dl>
          <div className="panel grid justify-items-center gap-2 px-4 py-8 text-center">
            <span className="rounded-full bg-primary/10 p-3 text-primary">
              <ChartNoAxesCombined aria-hidden="true" className="size-6" />
            </span>
            <h4 className="text-lg font-semibold">No campaigns to report yet</h4>
            <p className="max-w-md text-sm text-muted-foreground">
              Figures appear after a campaign launches or syncs from a connected ad account.
            </p>
            <Button variant="link" onClick={onCampaigns}>
              View campaign drafts and sync options <ArrowUpRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
      {data?.ready && data.totals.length > 0 && (
        <div className="grid min-w-0 gap-3">
          {data.totals.map((t) => (
            <article
              key={`${t.provider}-${t.currency}`}
              className="grid gap-3 rounded-xl border bg-card p-4"
            >
              <h4 className="font-semibold">
                {adProviderName(t.provider)}{" "}
                <span className="font-normal text-muted-foreground">
                  · {t.campaigns} campaign{t.campaigns === 1 ? "" : "s"}
                </span>
              </h4>
              <dl className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3 xl:grid-cols-5">
                {[
                  ["Daily budget (running)", money(t.dailyBudget ?? 0, t.currency)],
                  ["Spent", money(t.spend, t.currency)],
                  ["Impressions", figure(t.impressions)],
                  ["Clicks", figure(t.clicks)],
                  ["CTR", clickRate(t.clicks, t.impressions)],
                  ["Leads", figure(t.leads)],
                  ["Cost per lead", costPerLead(t.spend, t.leads, t.currency)],
                  ["Conversions", optionalFigure(t.conversions)],
                  ["Revenue", money(t.revenue ?? 0, "INR")],
                  ["ROAS", returnOnSpend(t.revenue, t.spend, t.currency)],
                ].map(([title, value]) => (
                  <div key={title} className="stat-tile min-w-0 [overflow-wrap:anywhere] px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{title}</dt>
                    <dd className="font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      )}
      {data?.ready && data.trends?.length ? <AdTrends rows={data.trends} /> : null}
      {data?.ready && data.campaigns.length > 0 && (
        <div className="panel grid min-w-0 gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">
              Campaigns · {rows.length} of {data.campaigns.length}
            </h4>
            <Button
              size="sm"
              variant="outline"
              disabled={!rows.length}
              onClick={() =>
                void deliverFile(
                  new Blob([campaignCsv(rows, from, to)], { type: "text/csv;charset=utf-8" }),
                  `campaigns-${from}-${to}.csv`,
                ).catch(onError)
              }
            >
              Export CSV
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Filters apply to this list and export. Totals and charts cover all campaigns in the date
            range.
          </p>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
            <Input
              aria-label="Search campaigns"
              placeholder="Campaign, account or owner"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="Platform"
              className="rounded-lg border bg-background p-2 text-sm"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
            >
              <option value="">All platforms</option>
              <option value="meta">Meta Ads</option>
              <option value="google">Google Ads</option>
            </select>
            <select
              aria-label="Status"
              className="rounded-lg border bg-background p-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              {[...new Set(data.campaigns.map((c) => c.status))].map((v) => (
                <option key={v} value={v}>
                  {adStatus(v).label}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort campaigns"
              className="rounded-lg border bg-background p-2 text-sm"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="">Default order</option>
              <option value="leads">Most leads</option>
              <option value="spend">Spend by currency ↓</option>
              <option value="name">Name A–Z</option>
            </select>
            <Button
              variant="outline"
              onClick={() => {
                setOrder("");
                setSearch("");
                setPlatform("");
                setStatus("");
              }}
            >
              Clear filters
            </Button>
          </div>
          {!rows.length ? (
            <p className="text-sm">No matching campaigns. Clear filters to see all.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-sm max-lg:block lg:min-w-[72rem]">
                <thead className="max-lg:sr-only bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    {[
                      "Campaign",
                      "Platform",
                      "Prepared by",
                      "Now",
                      "Daily budget",
                      "Spent",
                      "Impressions",
                      "Clicks",
                      "CTR",
                      "Leads",
                      "Cost per lead",
                      "Conversions",
                      "Revenue",
                      "ROAS",
                    ].map((title) => (
                      <th key={title} className="p-3 font-medium whitespace-nowrap">
                        {title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="max-lg:grid max-lg:gap-3 max-lg:bg-muted/40">
                  {rows.map((c) => (
                    <tr
                      key={c.taskId}
                      className="border-t max-lg:grid max-lg:grid-cols-2 max-lg:bg-card max-lg:p-2"
                    >
                      <td className="p-3 font-medium [overflow-wrap:anywhere] max-lg:col-span-2 lg:min-w-56 lg:max-w-72">
                        {c.name}
                        <span className="block text-xs text-muted-foreground font-normal">
                          {c.syncedAt
                            ? "Last sync · " +
                              new Date(c.syncedAt).toLocaleString("en-IN", {
                                timeZone: "Asia/Kolkata",
                                day: "numeric",
                                month: "short",
                                hour: "numeric",
                                minute: "2-digit",
                              }) +
                              " IST"
                            : "No sync recorded"}
                        </span>
                        {c.outside ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            Created outside the CRM{c.account ? ` · ${c.account}` : ""}
                          </span>
                        ) : null}
                        {c.outside ? (
                          <OutsideControls
                            id={c.taskId.replace(/^outside:/, "")}
                            provider={c.provider}
                            kind={c.kind ?? ""}
                            status={c.status}
                            name={c.name}
                          />
                        ) : (
                          <ManageCampaign id={c.taskId} board={board} onOpen={onOpen} />
                        )}
                      </td>
                      {[
                        ["Platform", adProviderName(c.provider)],
                        ["Prepared by", c.assignee ?? "—"],
                        ["Status", adStatus(c.status).label],
                        ["Daily budget", money(c.dailyBudget ?? 0, c.currency)],
                        ["Spent", money(c.spend, c.currency)],
                        ["Impressions", figure(c.impressions)],
                        ["Clicks", figure(c.clicks)],
                        ["CTR", clickRate(c.clicks, c.impressions)],
                        ["Leads", figure(c.leads)],
                        ["Cost per lead", costPerLead(c.spend, c.leads, c.currency)],
                        ["Conversions", optionalFigure(c.conversions)],
                        ["Revenue", money(c.revenue ?? 0, "INR")],
                        ["ROAS", returnOnSpend(c.revenue, c.spend, c.currency)],
                      ].map(([label, value]) => (
                        <td
                          key={label}
                          className="p-2 lg:p-3 lg:whitespace-nowrap max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]"
                        >
                          <span
                            aria-hidden="true"
                            className="block text-xs text-muted-foreground lg:hidden"
                          >
                            {label}
                          </span>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer font-medium">How these figures are calculated</summary>
        <p className="mt-2">
          Leads are the enquiries that reached Lead Desk marked with the campaign. Conversions are
          what the platform itself reported. Revenue is the payments Finance confirmed in these days
          for those leads, in INR. ROAS is available for INR accounts only. Charts show reported
          days only. Platform figures cover the last 30 days at most.
        </p>
      </details>
    </section>
  );
}

function AdTrends({ rows }: { rows: NonNullable<AdReport["trends"]> }) {
  const currencies = [
    ...new Set(rows.map((row) => row.currency).filter((code): code is string => code !== null)),
  ];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {[...currencies, null].map((currency) => {
        const points = rows.filter((row) => row.currency === currency);
        if (!points.length) return null;
        const title =
          currency === null ? "Leads received" : "Spend · " + (currency || "Currency unknown");
        return (
          <article className="min-w-0 rounded-xl border bg-card p-4" key={title}>
            <h4 className="mb-3 font-semibold">{title}</h4>
            <ResponsiveContainer width="100%" height={190}>
              <BarChart data={points}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="day"
                  fontSize={11}
                  minTickGap={20}
                  tickFormatter={(day: string) => day.slice(5)}
                />
                <YAxis allowDecimals={currency !== null} fontSize={11} width={56} />
                <Tooltip />
                <Bar
                  name={title}
                  dataKey={currency === null ? "leads" : "spend"}
                  fill={currency === null ? "#07846d" : "#5267bc"}
                  maxBarSize={32}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </article>
        );
      })}
    </div>
  );
}
