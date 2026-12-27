import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { DashboardGreeting } from "./DashboardGreeting";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([
  ["01:33", "night"],
  ["05:00", "morning"],
  ["12:00", "afternoon"],
  ["17:00", "evening"],
  ["21:00", "night"],
])("shows the full name at %s IST", (time, greeting) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`2026-12-24T${time}:00+05:30`));
  render(<DashboardGreeting fullName=" Super Admin " />);
  expect(screen.getByRole("heading").textContent).toBe(`Good ${greeting}, Super Admin`);
  expect(screen.getByText("24 December 2026")).toBeTruthy();
});

it("updates while open, after sleep and at midnight", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T11:59:59+05:30"));
  render(<DashboardGreeting fullName="Mohit Mehta" />);
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByText("Good afternoon, Mohit Mehta")).toBeTruthy();
  vi.setSystemTime(new Date("2026-12-24T23:59:59+05:30"));
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(screen.getByText("Good night, Mohit Mehta")).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByText("25 December 2026")).toBeTruthy();
});
