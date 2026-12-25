// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { ListToolbar, PageHeader, StatCard, StatCardRow, useToast } from "../src/components/common/index.ts";
import { ThemeToggle } from "../src/components/common/ThemeToggle.tsx";
import { ToastProvider } from "../src/components/common/Toast.tsx";
import { keep, kept } from "../src/lib/kept.ts";
import { renderAt } from "./render.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.documentElement.className = "";
  document.cookie = "theme=; max-age=0; path=/";
});

describe("PageHeader", () => {
  it("shows the title as the page heading, the subtitle and the actions", async () => {
    renderAt(<PageHeader title="Purchase Orders" subtitle="All orders" action={<span>actions</span>} backTo="/" />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Purchase Orders");
    expect(screen.getByText("All orders")).toBeTruthy();
    expect(screen.getByText("actions")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go back" }).getAttribute("href")).toBe("/");
  });

  it("a back handler is a button and wins over a back link", async () => {
    const onBack = vi.fn();
    renderAt(<PageHeader title="PO" onBack={onBack} backTo="/po" />);
    fireEvent.click(await screen.findByRole("button", { name: "Go back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: "Go back" })).toBeNull();
  });
});

describe("StatCard", () => {
  it("reads a rupee amount as rupees and shows the trend", () => {
    render(
      <StatCardRow>
        <StatCard title="Total Value" value="-₹1,200.50" trend={{ value: "3 this week", direction: "up" }} />
      </StatCardRow>,
    );
    const summary = screen.getByRole("region", { name: "Page summary" });
    expect(summary.textContent).toBe("Total Value-₹ rupees 1,200.50Trending up:↑3 this week");
  });

  it("is a link with `to`, a button with `onClick`, and plain otherwise", async () => {
    const onClick = vi.fn();
    renderAt(
      <>
        <StatCard title="Open" value={4} to="/po" />
        <StatCard title="Pending" value={2} onClick={onClick} />
        <StatCard title="Closed" value={9} />
      </>,
    );
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/po");
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Closed").closest("a, button")).toBeNull();
  });
});

describe("ListToolbar", () => {
  it("binds the search box and shows the list's controls", () => {
    const onChange = vi.fn();
    render(
      <ListToolbar search={{ value: "70001", onChange }}>
        <span>filters</span>
      </ListToolbar>,
    );
    const box = screen.getByRole("textbox", { name: "Search" });
    expect((box as HTMLInputElement).value).toBe("70001");
    fireEvent.change(box, { target: { value: "70002" } });
    expect(onChange).toHaveBeenCalledWith("70002");
    expect(screen.getByText("filters")).toBeTruthy();
  });
});

describe("Toast", () => {
  function Raise() {
    const { error } = useToast();
    return (
      <button type="button" onClick={() => error("Save failed", "Number already used in this FY.")}>
        raise
      </button>
    );
  }

  it("shows the title and message, and closes itself after 4 s", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Raise />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "raise" }));
    // The announcement: the region around the toasts, which is there before one is.
    const announced = () => document.querySelector("[aria-live=polite]")?.textContent;
    expect(announced()).toBe("Save failedNumber already used in this FY.");
    act(() => vi.advanceTimersByTime(3999));
    expect(announced()).toBe("Save failedNumber already used in this FY.");
    act(() => vi.advanceTimersByTime(1));
    expect(announced()).toBe("");
  });

  it("closes on its close button", () => {
    render(
      <ToastProvider>
        <Raise />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "raise" }));
    expect(screen.getByText("Save failed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close message" }));
    expect(screen.queryByText("Save failed")).toBeNull();
  });
});

describe("ThemeToggle", () => {
  it("switches to dark and back, and remembers the choice", () => {
    render(<ThemeToggle />);
    const toggle = screen.getByRole("button", { name: "Dark mode" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect([document.documentElement.classList.contains("dark"), kept("theme")]).toEqual([true, "dark"]);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect([document.documentElement.classList.contains("dark"), kept("theme")]).toEqual([false, "light"]);
  });

  it("starts from the remembered theme", () => {
    keep("theme", "dark");
    render(<ThemeToggle />);
    expect(screen.getByRole("button", { name: "Dark mode" }).getAttribute("aria-pressed")).toBe("true");
  });
});
