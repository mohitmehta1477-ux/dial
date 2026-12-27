import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  decideLeave,
  listLeaves,
  uploadEmployeeDocument,
  employeeDocumentFile,
} from "../../deploy/hostinger/mysql/hr.mjs";
vi.mock("../../deploy/hostinger/mysql/auth.mjs", () => ({
  resolveSession: async (_: unknown, token: string) => ({
    id: token,
    roles: [token === "hr" ? "hr_executive" : "team_member"],
  }),
}));
const user = randomUUID(),
  manager = randomUUID(),
  id = randomUUID();
function db(stored = true) {
  const files = new Map<string, string>();
  const c = {
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
    execute: vi.fn(async (sql: string, params: string[] = []) => {
      if (sql.includes("LEFT JOIN designations"))
        return [[{ id: user, manager_id: manager }, { id: manager }]];
      if (sql.includes("FROM departments")) return [[]];
      if (sql.includes("FROM leave_requests") && sql.includes("FOR UPDATE"))
        return [[{ user_id: user, status: "approved" }]];
      if (sql.includes("FROM leave_requests"))
        return [
          params.includes(user) || sql.includes("1=1")
            ? [{ id, user_id: user, status: "pending" }]
            : [],
        ];
      if (sql.includes("FROM profiles WHERE id")) return [[{ id: user }]];
      if (sql.includes("INSERT INTO employee_documents")) files.set(params[0], params[1]);
      if (sql.includes("JOIN hostinger_employee_document_files"))
        return [
          [
            {
              user_id: files.get(params[0]),
              stored_size: stored ? 4 : 0,
              bytes: Buffer.from("%PDF"),
            },
          ],
        ];
      return [[]];
    }),
  };
  return { ...c, getConnection: async () => c };
}
it("exposes the pending request to a direct manager and HR only within server scope", async () => {
  const pool = db();
  for (const actor of [manager, "hr", user]) expect(await listLeaves(pool, actor)).toHaveLength(1);
  expect(await listLeaves(pool, "outsider")).toHaveLength(0);
  for (const actor of [manager, "hr"])
    await expect(
      decideLeave(pool, actor, { id, status: "rejected", note: null, pendingOnly: true }),
    ).rejects.toThrow("leave-already-reviewed");
  for (const actor of [user, "outsider"])
    await expect(
      decideLeave(pool, actor, { id, status: "approved", note: null, pendingOnly: true }),
    ).rejects.toThrow("permission-denied");
  expect(pool.commit).not.toHaveBeenCalled();
});
const doc = {
  user_id: user,
  title: "ID",
  fileName: "ID.pdf",
  mime: "application/pdf",
  doc_type: "id_proof",
  data: Buffer.from("%PDF").toString("base64"),
};
it("keeps each upload private to its own employee and HR", async () => {
  const pool = db();
  for (const target of [user, manager]) {
    const file = await uploadEmployeeDocument(pool, "hr", { ...doc, user_id: target });
    expect((await employeeDocumentFile(pool, target, file)).data).toEqual(doc.data);
    await expect(
      employeeDocumentFile(pool, target === user ? manager : user, file),
    ).rejects.toThrow("record-not-found");
  }
  expect(pool.commit).toHaveBeenCalledTimes(2);
  await expect(uploadEmployeeDocument(pool, user, doc)).rejects.toThrow("permission-denied");
});
it("rolls back if the saved byte count differs", async () => {
  const pool = db(false);
  await expect(uploadEmployeeDocument(pool, "hr", doc)).rejects.toThrow("document-not-stored");
  expect(pool.rollback).toHaveBeenCalledOnce();
});
