import { afterEach, it, expect, vi } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LeaveTab } from "./LeaveTab";
import { DocumentsTab } from "./DocumentsTab";
import { db } from "@/lib/crm/db";
import { hostingerAdapter } from "@/lib/crm/adapter.hostinger";

vi.mock("@/lib/crm/backend", () => ({ isHostingerBackend: true }));
vi.mock("@/lib/crm/adapter.supabase", () => ({ supabaseAdapter: {} }));
vi.mock("./TeamTools", () => ({ DocumentExpiry: () => null }));
vi.mock("@/lib/crm/db", () => ({
  db: {
    listEmployees: async () => [
      { id: "one", full_name: "Anu" },
      { id: "two", full_name: "Ravi" },
    ],
    listLeaves: async () =>
      ["one", "two", "me"].map((id) => ({
        id,
        user_id: id,
        leave_type: "casual",
        status: id === "two" ? "approved" : "pending",
        reason: "Reason " + id,
      })),
    decideLeave: vi.fn(),
    listEmployeeDocuments: vi.fn(async () => []),
    uploadEmployeeDocument: vi.fn(),
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
function show(child: React.ReactElement) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {child}
    </QueryClientProvider>,
  );
}
it.each(["Approve", "Reject"])(
  "manager can %s only another employee's pending request",
  async (label) => {
    show(<LeaveTab inbox manage meId="me" />);
    fireEvent.click(await screen.findByText(label));
    expect(screen.queryByText("Reason me")).toBeNull();
    expect(screen.queryByText("Reason two")).toBeNull();
    await waitFor(() =>
      expect(db.decideLeave).toHaveBeenCalledWith(
        "one",
        label === "Approve" ? "approved" : "rejected",
        null,
      ),
    );
  },
);
it("clears the picker and uploads the same file for two separate employees", async () => {
  show(<DocumentsTab manage meId="hr" />);
  await screen.findByText("Anu");
  const file = new File(["%PDF-1.4"], "letter.pdf");
  for (const id of ["one", "two"]) {
    fireEvent.change(screen.getByLabelText("Employee"), { target: { value: id } });
    expect(screen.getByText("Upload")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Document file"), { target: { files: [file] } });
    fireEvent.click(screen.getByText("Upload"));
    await screen.findByText(/Uploaded for/);
    expect(db.uploadEmployeeDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({ user_id: id, file }),
    );
    expect(db.listEmployeeDocuments).toHaveBeenCalledWith(id);
  }
});
it("detects a PDF when the device supplies no MIME type", async () => {
  const fetcher = vi.fn(async () => Response.json({ id: "file" }));
  vi.stubGlobal("fetch", fetcher);
  const file = new File(["%PDF"], "proof.pdf");
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new TextEncoder().encode("%PDF").buffer,
  });
  await hostingerAdapter.uploadEmployeeDocument({
    file,
    user_id: "one",
    title: "Proof",
    doc_type: "other",
  });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/hostinger/account",
    expect.objectContaining({ body: expect.stringContaining('"mime":"application/pdf"') }),
  );
});
