import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { hrApi, type EmployeePay } from "@/lib/crm/hr-payroll";
import { PaySetup } from "./PaySetup";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function mount() {
  return render(<QueryClientProvider client={new QueryClient()}>
    <PaySetup employees={[{id:"staff", full_name:"Test", email:null, company:null, employee_code:null,
      designation:null, designation_id:null, phone:null, department_id:null, manager_id:null,
      manager_locked:false, is_active:true, joined_on:"2026-01-01", roles:["team_member"]}]}
      shifts={[]} structures={[{id:"s", name:"Office", earnings:[], deductions:[]}]} />
  </QueryClientProvider>);
}
it("keeps a gross saved without a structure and restores it on reload", async () => {
  let rows: EmployeePay[] = [];
  vi.spyOn(hrApi,"pay").mockImplementation(async () => rows);
  vi.spyOn(hrApi,"savePay").mockImplementation(async pay => { rows = [pay]; return {ok:true,pay}; });
  const page = mount();
  fireEvent.change(await screen.findByLabelText(/Monthly gross/),{target:{value:"₹1,20,000.50"}});
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText(/Choose a salary structure/);
  page.unmount();
  mount();
  expect(await screen.findByDisplayValue("120000.5")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Salary structure"),{target:{value:"s"}});
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText(/Saved · .*monthly gross$/);
  expect(rows[0]).toMatchObject({monthly_gross:120000.5,structure_id:"s"});
});
it("prevents blank overwrites and retains edits on failed verification", async () => {
  const pay = {user_id:"staff",monthly_gross:20000,structure_id:null,shift_id:null};
  vi.spyOn(hrApi,"pay").mockResolvedValue([pay]);
  vi.spyOn(hrApi,"savePay").mockResolvedValue({ok:true,pay});
  mount();
  const input = await screen.findByDisplayValue("20000");
  fireEvent.change(input,{target:{value:""}});
  expect(screen.getByText("Save").hasAttribute("disabled")).toBe(true);
  fireEvent.change(input,{target:{value:"25000"}});
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText(/Could not confirm/);
  expect(screen.getByDisplayValue("25000")).toBeTruthy();
});
