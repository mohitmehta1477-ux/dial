import { cleanup, fireEvent, screen, render } from "@testing-library/react";
import { it, expect, afterEach } from "vitest";
import { reportCsv, ReportGrid } from "./ReportGrid";
import { batchWarnings } from "./batch-check";
afterEach(cleanup);
it("keeps report filters, numeric sorting and pages consistent", () => {
  render(
    <ReportGrid
      title="Sales"
      expanded
      rows={Array.from({ length: 27 }, (_, i) => ({ name: "Visit " + i, amount: String(i) }))}
    />,
  );
  expect(screen.queryByText("Visit 25")).toBeNull();
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByText("Visit 25")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Visit 2" } });
  expect(screen.getByText("Export CSV (8)")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /amount/i }));
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Visit 2");
  fireEvent.click(screen.getByRole("button", { name: /amount/i }));
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Visit 26");
});
it("keeps CSV text inert and preserves negative numbers, Hindi and quotes", () => {
  expect(reportCsv(["title", "amount"], [{ title: ' =SUM("घर")', amount: -5 }])).toContain(
    `"' =SUM(""घर"")","-5"`,
  );
});
it("flags repeated account slots across timezones but keeps platforms independent", () => {
  const a = {
    id: "1",
    platform: "instagram",
    account: "100",
    runAt: "2030-01-01T12:00:00Z",
    caption: "Tour",
  };
  const b = { ...a, id: "2", runAt: "2030-01-01T17:30:20+05:30", caption: "  tour  " };
  expect(batchWarnings([a, b])).toHaveLength(2);
  expect(batchWarnings([a, { ...b, account: "2" }, { ...b, platform: "facebook" }])).toHaveLength(
    0,
  );
});
