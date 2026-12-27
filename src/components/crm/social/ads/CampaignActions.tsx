import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { socialWorkApi, type SocialBoard, type SocialTask } from "@/lib/crm/social";
import { adsApi } from "@/lib/crm/social-ads";
import { field, onError } from "../shared";
import { OutsideAction } from "../Growth";
import { adFailureText } from "./ads-text";
import { AdCampaignPanel } from "./AdCampaignPanel";

export type CampaignContext = { board: SocialBoard; onOpen: (task: SocialTask) => void };
export function DirectCampaign({ board, onOpen }: CampaignContext) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const create = useMutation({
    mutationFn: async () => {
      const start = new Date(),
        deadline = new Date(date + "T23:59:59+05:30");
      if (!(deadline > start)) throw new Error("Select today or a later date for preparation.");
      return socialWorkApi.create({
        directAd: true,
        assigneeIds: [board.userId],
        category: "marketing",
        workType: "ad_campaign",
        title: name.trim(),
        instructions: "Prepare and review the ad before launch.",
        priority: "medium",
        startAt: start.toISOString(),
        deadline: deadline.toISOString(),
        needsShoot: false,
        subtasks: [],
        target: 1,
      });
    },
    onError,
    onSuccess: async ({ id }) => {
      setOpen(false);
      setName("");
      await Promise.all(
        ["social-board", "ads-campaigns"].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      );
      const task = qc.getQueryData<SocialBoard>(["social-board"])?.tasks.find((t) => t.id === id);
      if (task) onOpen(task);
      else toast.message("Campaign task created. Refresh the list to open it.");
    },
  });
  if (!board.canManage || (board.isHead && !board.isSuperAdmin)) return null;
  return (
    <>
      <Button
        onClick={() => {
          setDate(new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10));
          setOpen(true);
        }}
      >
        Create campaign
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!create.isPending) setOpen(v);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create campaign</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!create.isPending) create.mutate();
            }}
          >
            <label className={field}>
              Campaign name
              <Input
                required
                autoFocus
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Modular kitchens · Delhi"
              />
            </label>
            <label className={field}>
              Prepare by (IST)
              <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <p className="text-sm text-muted-foreground">
              This creates a task for you. Choose the ad dates and budget next.{" "}
              {board.isSuperAdmin
                ? "Review and confirm before launch."
                : "Your Head must approve before you can launch."}
            </p>
            <Button disabled={create.isPending || name.trim().length < 3}>
              {create.isPending ? "Creating…" : "Continue to ad setup"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

// A campaign can outlive the 200 most recent tasks on the social board.
export function ManageCampaign({ board, onOpen, id }: CampaignContext & { id: string }) {
  const [open, setOpen] = useState(false);
  const task = board.tasks.find((t) => t.id === id);
  const detail = useQuery({
    queryKey: ["ads-campaign", id],
    queryFn: () => adsApi.campaign(id),
    enabled: open,
  });
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => (task ? onOpen(task) : setOpen(true))}>
        {board.canManage || task?.assignee_id === board.userId ? "Edit / Manage" : "View campaign"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{detail.data?.taskTitle || "Campaign details"}</DialogTitle>
          </DialogHeader>
          {detail.data ? (
            <AdCampaignPanel taskId={id} detail={detail.data} />
          ) : detail.isError ? (
            <p role="alert">{detail.error.message}</p>
          ) : (
            "Loading…"
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function OutsideControls({
  id,
  status,
  name,
  provider,
  kind,
}: {
  id: string;
  status: string;
  name: string;
  provider: string;
  kind?: string;
}) {
  if (kind === "VIDEO" || !["active", "paused"].includes(status)) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {provider === "meta" && <CampaignEdit taskId={id} name={name} outside />}
      <OutsideAction id={id} status={status} name={name} />
    </div>
  );
}

export function CampaignEdit({
  taskId,
  name,
  outside = false,
  reopen = false,
}: {
  taskId: string;
  name: string;
  outside?: boolean;
  reopen?: boolean;
}) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [next, setNext] = useState(name);
  const edit = useMutation({
    mutationFn: () =>
      adsApi.edit(
        reopen
          ? { taskId, op: "reopen", confirm: true }
          : { taskId, op: "rename", name: next.trim(), previous: name, outside, confirm: true },
      ),
    onError,
    onSuccess: async (r) => {
      if (!r.ok) {
        toast.error(adFailureText(r.reason, r.detail));
        return;
      }
      setEditing(false);
      await Promise.all(
        ["ads-campaign", "ads-campaigns", "ads-report", "social-board", "social-detail"].map(
          (key) => qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast.success(
        reopen ? "Draft reopened. Save and submit for approval again." : "Name updated on Meta.",
      );
    },
  });
  if (reopen)
    return (
      <Button
        variant="outline"
        disabled={edit.isPending}
        onClick={() => {
          if (
            window.confirm("Return to draft? This clears any approval and requires another review.")
          )
            edit.mutate();
        }}
      >
        Return to draft
      </Button>
    );
  if (!editing)
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setNext(name);
          setEditing(true);
        }}
      >
        Edit name
      </Button>
    );
  return (
    <div className="grid min-w-48 gap-2 rounded-lg border bg-background p-3">
      <label className={field}>
        Meta campaign name
        <Input value={next} maxLength={120} onChange={(e) => setNext(e.target.value)} />
      </label>
      <Button
        size="sm"
        disabled={edit.isPending || next.trim() === name || next.trim().length < 3}
        onClick={() => {
          if (window.confirm("Rename “" + name + "” to “" + next.trim() + "” on Meta?"))
            edit.mutate();
        }}
      >
        {edit.isPending ? "Updating…" : "Save on Meta"}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={edit.isPending}
        onClick={() => setEditing(false)}
      >
        Cancel
      </Button>
    </div>
  );
}
