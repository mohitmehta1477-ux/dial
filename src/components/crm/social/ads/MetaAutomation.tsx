import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { socialRequest } from "@/lib/crm/social";
import { Button } from "@/components/ui/button";
import { onError } from "../shared";
type Status = {
  forms: number;
  signed: boolean;
  greeting: boolean;
  capi: boolean;
  test: boolean;
  jobs: {
    id: string;
    kind: string;
    state: string;
    suffix: string;
    reason: string | null;
    attempts: number;
    updated_at: string;
  }[];
};
export function MetaAutomation() {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["meta-automation"],
    queryFn: () => socialRequest<Status>("meta-automation"),
    enabled: open,
    retry: false,
    refetchInterval: open ? 60000 : false,
  });
  const retry = useMutation({
    mutationFn: (retry: string) => socialRequest("meta-automation", { retry }),
    onSuccess: () => void query.refetch(),
    onError,
  });
  const d = query.data;
  return (
    <details
      className="rounded-xl border p-3 text-sm"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">
        Instant Forms · WhatsApp · Conversions
      </summary>
      {open && (
        <div className="mt-3 grid gap-3">
          <p>
            Meta callback ·{" "}
            <code className="break-all">{window.location.origin}/api/public/social-webhook</code>
          </p>
          <p className="text-xs text-muted-foreground">
            Hostinger settings only. Confirm delivery with a test form before launch. Accepted means
            WhatsApp received the request. Review uncertain sends before contacting anyone again.
          </p>
          {query.isError && (
            <p role="alert">
              Check Super Admin access and import the Meta automation SQL. {query.error.message}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Refresh status
          </Button>
          {d && (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  "Webhook · " + (d.signed ? "Configured" : "Off"),
                  "Forms · " + d.forms,
                  "Greeting · " + (d.greeting ? "Configured" : "Off"),
                  "Conversions · " + (d.capi ? (d.test ? "Test" : "Configured") : "Off"),
                ].map((x) => (
                  <span key={x} className="rounded-lg bg-muted p-2">
                    {x}
                  </span>
                ))}
              </div>
              <p>Recent jobs · up to 50, issues first</p>
              {!d.jobs.length && <p>No lead events yet.</p>}
              {d.jobs.map((j) => (
                <div
                  key={j.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2"
                >
                  <div>
                    <strong>
                      {j.kind} · …{j.suffix}
                    </strong>
                    <p>
                      {j.state} · {j.attempts} attempts {j.reason && " · " + j.reason}
                    </p>
                    <small>
                      {j.id.slice(0, 8)} · {j.updated_at.slice(0, 19)} UTC
                    </small>
                  </div>
                  {j.state === "failed" && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={retry.isPending}
                      onClick={() => {
                        if (window.confirm("Retry this failed job using current settings?"))
                          retry.mutate(j.id);
                      }}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </details>
  );
}
