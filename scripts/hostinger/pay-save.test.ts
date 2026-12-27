import { randomUUID } from "node:crypto";
import { expect,it,vi } from "vitest";
import { saveEmployeePay } from "../../deploy/hostinger/mysql/hr-payroll.mjs";
vi.mock("../../deploy/hostinger/mysql/auth.mjs", () => ({
  resolveSession: async (_c: unknown, role: string) => ({id:randomUUID(),roles:[role]}),
}));
const pay = {user_id:randomUUID(),structure_id:null,monthly_gross:30000.5,shift_id:null};
function db(gross:string) {
  const c = {beginTransaction:vi.fn(),release:vi.fn(),commit:vi.fn(),rollback:vi.fn(),
    execute:vi.fn(async (q:string) => {
      if(q.includes("FROM profiles")) return [[{id:pay.user_id}]];
      if(q.includes("FROM hostinger_employee_pay")) return [[{...pay,monthly_gross:gross}]];
      return [[]];
    })};
  return {...c,getConnection:async () => c};
}
it("confirms the stored decimal before commit",async () => {
  const pool=db("30000.50");
  expect(await saveEmployeePay(pool,"hr_executive",pay)).toEqual({ok:true,pay});
  expect(pool.commit).toHaveBeenCalledOnce();
});
it("rolls back a mismatch",async () => {
  const pool=db("0");
  await expect(saveEmployeePay(pool,"hr_head",pay)).rejects.toThrow("pay-verification-failed");
  expect(pool.rollback).toHaveBeenCalledOnce();
  expect(pool.commit).not.toHaveBeenCalled();
});
it("rejects a non-HR employee before reading pay",async () => {
  const pool=db("0");
  await expect(saveEmployeePay(pool,"team_member",pay)).rejects.toThrow("permission-denied");
  expect(pool.execute).not.toHaveBeenCalled();
});
