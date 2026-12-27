import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";

const timeZone = "Asia/Kolkata";
const hourInIndia = new Intl.DateTimeFormat("en-IN", {
  timeZone,
  hour: "2-digit",
  hourCycle: "h23",
});

export function DashboardGreeting({ fullName }: { fullName: string | null | undefined }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      // IST hour boundaries occur at half past the UTC hour.
      const hour = 3600000;
      timer = window.setTimeout(refresh, hour - ((current.getTime() + hour / 2) % hour));
    }
    refresh();
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const h = Number(hourInIndia.format(now));
  const greeting =
    h < 5 || h >= 21
      ? "Good night"
      : h < 12
        ? "Good morning"
        : h < 17
          ? "Good afternoon"
          : "Good evening";
  const name = fullName?.trim();
  return (
    <header className="dashboard-hero flex flex-col gap-5 p-6 shadow-raised sm:flex-row sm:items-end sm:justify-between sm:p-8">
      <h1 className="text-display min-w-0 whitespace-normal [overflow-wrap:anywhere] text-primary-foreground">
        {greeting}
        {name ? `, ${name}` : ""}
      </h1>
      <div className="flex shrink-0 items-center gap-3 rounded-lg border border-primary-foreground/15 bg-primary-foreground/10 px-4 py-3">
        <span className="grid size-9 place-items-center rounded-md bg-primary-foreground/15">
          <CalendarDays className="size-4 text-primary-foreground" />
        </span>
        <div>
          <p className="text-xs font-semibold text-primary-foreground">
            {now.toLocaleDateString("en-IN", { timeZone, weekday: "long" })}
          </p>
          <p className="text-xs text-primary-foreground/70">
            {now.toLocaleDateString("en-IN", {
              timeZone,
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
      </div>
    </header>
  );
}
