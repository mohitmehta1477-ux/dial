import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DirectCampaign, OutsideControls } from "./CampaignActions";
import { CampaignEditor } from "./CampaignEditor";
import { AdsReport } from "./AdsReport";
import { blankMeta } from "./ads-text";
import { adsApi } from "@/lib/crm/social-ads";
import { socialWorkApi, type SocialBoard } from "@/lib/crm/social";
import type { ReactElement } from "react";

const board: SocialBoard = {
  userId: "manager",
  canManage: true,
  isHead: false,
  isSuperAdmin: false,
  people: [],
  tasks: [],
  performance: { completion: 0, onTime: 0, quality: 0, firstApproval: 0, target: 0, total: 0 },
  employeePerformance: [],
};
const show = (node: ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
  return qc;
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("creates one manager task, then opens it without a launch request", async () => {
  const create = vi.spyOn(socialWorkApi, "create").mockResolvedValue({ id: "one", ids: ["one"] });
  const launch = vi.spyOn(adsApi, "run").mockResolvedValue({ ok: true });
  const onOpen = vi.fn();
  const client = show(<DirectCampaign board={board} onOpen={onOpen} />);
  client.setQueryData(["social-board"], { tasks: [{ id: "one" }] });
  fireEvent.click(screen.getByText("Create campaign"));
  fireEvent.change(screen.getByLabelText("Campaign name"), { target: { value: "Kitchens" } });
  fireEvent.click(screen.getByText("Continue to ad setup"));
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ id: "one" }));
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      directAd: true,
      assigneeIds: ["manager"],
      workType: "ad_campaign",
      category: "marketing",
    }),
  );
  expect(launch).not.toHaveBeenCalled();
});
it("does not offer direct creation to employees", () => {
  show(<DirectCampaign board={{ ...board, canManage: false }} onOpen={vi.fn()} />);
  expect(screen.queryByText("Create campaign")).toBeNull();
});
it("does not substitute a different ad account when the original is disconnected", () => {
  show(
    <CampaignEditor
      taskId="one"
      onSaved={vi.fn()}
      detail={{
        adTask: true,
        accounts: [
          {
            provider: "meta",
            accountId: "new",
            accountName: "Interior",
            currency: "INR",
            needsReconnect: false,
          },
        ],
        campaign: {
          id: "c",
          provider: "meta",
          name: "Campaign",
          draft: { ...blankMeta(), accountId: "old" },
          status: "draft",
          link: null,
          currency: "INR",
          launchedAt: null,
          lastError: null,
          lastErrorDetail: null,
          syncedAt: null,
          totals: { impressions: 0, clicks: 0, spend: 0, results: 0, leads: 0 },
        },
      }}
    />,
  );
  expect(screen.getByText("Save campaign")).toBeDisabled();
  fireEvent.change(screen.getByDisplayValue("Choose the billing account"), {
    target: { value: "new" },
  });
  expect(screen.getByText("Save campaign")).toBeEnabled();
  expect(screen.getByText("Ad set name")).toBeInTheDocument();
});
it("edits an outside Meta campaign from Reports only after confirmation", async () => {
  vi.spyOn(adsApi, "report").mockResolvedValue({
    ready: true,
    from: "2026-12-01",
    to: "2026-12-23",
    totals: [],
    campaigns: [
      {
        taskId: "outside:one",
        name: "Kitchen",
        provider: "meta",
        status: "active",
        outside: true,
        currency: "INR",
        assignee: null,
        impressions: 1,
        clicks: 0,
        spend: 0,
        leads: 0,
      },
    ],
  });
  const edit = vi.spyOn(adsApi, "edit").mockResolvedValue({ ok: true });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  show(<AdsReport onCampaigns={vi.fn()} board={{ ...board, isHead: true }} onOpen={vi.fn()} />);
  fireEvent.click(await screen.findByText("Edit name"));
  fireEvent.change(screen.getByLabelText("Meta campaign name"), {
    target: { value: "Delhi kitchens" },
  });
  fireEvent.click(screen.getByText("Save on Meta"));
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save on Meta"));
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      op: "rename",
      outside: true,
      taskId: "one",
      previous: "Kitchen",
      name: "Delhi kitchens",
      confirm: true,
    }),
  );
  expect(confirm).toHaveBeenCalledTimes(2);
});
it("leaves unsupported video controls hidden", () => {
  show(<OutsideControls id="one" status="active" name="Kitchens" provider="google" kind="VIDEO" />);
  expect(screen.queryByText("Pause")).toBeNull();
});
it("opens campaign management from an empty report and sets the selected range", async () => {
  const open = vi.fn();
  const api = vi
    .spyOn(adsApi, "report")
    .mockResolvedValue({ ready: true, from: "", to: "", totals: [], campaigns: [] });
  show(<AdsReport board={board} onOpen={vi.fn()} onCampaigns={open} />);
  fireEvent.click(await screen.findByText(/View campaign drafts/));
  expect(open).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Last 7 days"));
  const end = new Date(Date.now() + 330 * 60000);
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith({
      from: new Date(end.getTime() - 6 * 86400000).toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
    }),
  );
});

it("exports only matching rows and protects spreadsheet text", async () => {
  const download = await import("@/lib/crm/file-download");
  const save = vi.spyOn(download, "deliverFile").mockResolvedValue(undefined);
  const base = {
    provider: "meta",
    outside: true,
    currency: "INR",
    assignee: null,
    impressions: 1,
    clicks: 0,
    spend: 0,
    leads: 0,
    status: "active",
  } as const;
  vi.spyOn(adsApi, "report").mockResolvedValue({
    ready: true,
    from: "",
    to: "",
    totals: [],
    campaigns: [
      { ...base, taskId: "outside:1", name: "=Kitchen" },
      { ...base, taskId: "outside:2", name: "Office" },
    ],
  });
  show(<AdsReport board={board} onOpen={vi.fn()} onCampaigns={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText("Search campaigns"), {
    target: { value: "kitchen" },
  });
  fireEvent.click(screen.getByText("Export CSV"));
  const blob = save.mock.calls[0]?.[0];
  if (!blob) throw new Error("Missing export");
  const reader = new FileReader();
  const content = await new Promise((resolve) => {
    reader.addEventListener("load", () => resolve(reader.result));
    reader.readAsText(blob);
  });
  expect(content).toContain("'=Kitchen");
  expect(content).not.toContain("Office");
});
