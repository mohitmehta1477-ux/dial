import type { AdReport } from "@/lib/crm/social-ads";
import { adProviderName, adStatus } from "./ads-text";

function cell(input: string | number | null | undefined) {
  if (typeof input === "number") return String(input);
  const text = input ?? "";
  const prefix = /^\s*[=+@-]/.test(text) ? "'" : "";
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function campaignCsv(rows: AdReport["campaigns"], from: string, to: string) {
  const headings = [
    "From (IST)",
    "To (IST)",
    "Campaign",
    "Platform",
    "Account",
    "Prepared by",
    "Status",
    "Currency",
    "Daily budget",
    "Spend",
    "Impressions",
    "Clicks",
    "CTR (%)",
    "CRM leads",
    "Cost per lead",
    "Conversions",
    "Revenue (INR)",
    "ROAS",
    "Last sync (ISO)",
  ];
  const values = rows.map((c) => [
    from,
    to,
    c.name,
    adProviderName(c.provider),
    c.account,
    c.assignee,
    adStatus(c.status).label,
    c.currency,
    c.dailyBudget,
    c.spend,
    c.impressions,
    c.clicks,
    c.impressions ? (100 * c.clicks) / c.impressions : null,
    c.leads,
    c.leads ? c.spend / c.leads : null,
    c.conversions,
    c.revenue,
    c.currency === "INR" && c.spend && c.revenue != null ? c.revenue / c.spend : null,
    c.syncedAt,
  ]);
  return "\uFEFF" + [headings, ...values].map((row) => row.map(cell).join(",")).join("\r\n");
}
