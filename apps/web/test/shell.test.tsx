// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { AppChrome } from "../src/components/common/index.ts";
import { SidebarNav } from "../src/components/common/SidebarNav.tsx";
import { renderAt } from "./render.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.className = "";
  localStorage.clear();
});

/** Each sidebar group's label and its links' names and targets, in order. */
function sidebarGroups(): Array<[string, Array<[string, string | null]>]> {
  const nav = screen.getByRole("navigation");
  return Array.from(nav.children, (group) => [
    group.querySelector(".role-field-label")?.textContent ?? "",
    within(group as HTMLElement)
      .getAllByRole("link")
      .map((link) => [link.textContent ?? "", link.getAttribute("href")]),
  ]);
}

describe("SidebarNav (INV-67)", () => {
  it("groups every screen under plain words, without Sourcing", async () => {
    renderAt(<SidebarNav />);
    await screen.findByRole("navigation");
    expect(sidebarGroups()).toEqual([
      [
        "Work",
        [
          ["Home", "/"],
          ["Purchase orders", "/po"],
          ["Delivery challans", "/dc"],
          ["Invoices", "/invoice"],
          ["Store receipts (SRV)", "/srv"],
        ],
      ],
      [
        "Reports",
        [
          ["Delivery tracker", "/delivery-tracker"],
          ["Mismatches", "/deviations"],
          ["Daily reports", "/reports"],
        ],
      ],
      [
        "More",
        [
          ["History", "/system/ledger"],
          ["Settings", "/settings"],
        ],
      ],
    ]);
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
  });

  it.each([
    ["/po/7000123", "Purchase orders"],
    ["/system/ledger", "History"],
    ["/", "Home"],
  ])("on %s marks %s as the current page, and only it", async (path, current) => {
    renderAt(<SidebarNav />, path);
    const nav = await screen.findByRole("navigation");
    const marked = within(nav)
      .getAllByRole("link")
      .filter((l) => l.getAttribute("aria-current") === "page");
    expect(marked.map((l) => l.textContent)).toEqual([current]);
  });
});

describe("AppChrome", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(JSON.stringify({ ok: true })));
    });
  });
  const fetched: string[] = [];

  it("frames the page with the sidebar, search, shortcuts and theme toggle", async () => {
    renderAt(
      <AppChrome>
        <p>page body</p>
      </AppChrome>,
      "/po",
    );
    const header = await screen.findByRole("banner");
    expect(within(header).getByRole("button", { name: /Search any number or name/ })).toBeTruthy();
    expect(
      within(header)
        .getAllByRole("link")
        .map((l) => [l.textContent, l.getAttribute("href")]),
    ).toEqual([["Get from BHEL", "/po/ingest-bhel"]]);
    expect(within(header).getByRole("button", { name: "Log out" })).toBeTruthy();
    expect(within(header).getByRole("button", { name: "Dark mode" })).toBeTruthy();
    expect(within(screen.getByRole("main")).getByText("page body")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Main navigation" })).toBeTruthy();
  });

  it("Log out ends the session, says so and goes to the login screen", async () => {
    fetched.length = 0;
    const { router } = renderAt(<AppChrome>body</AppChrome>, "/po");
    await userEvent.click(await screen.findByRole("button", { name: "Log out" }));
    expect(await screen.findByText("Logged out")).toBeTruthy();
    expect(fetched).toEqual(["/api/auth/logout"]);
    expect(router.state.location.pathname).toBe("/auth/login");
  });

  it("Ctrl+K opens the search dialog and Escape closes it", async () => {
    renderAt(<AppChrome>body</AppChrome>);
    await screen.findByRole("banner");
    await userEvent.keyboard("{Control>}k{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    expect(within(dialog).getByPlaceholderText("Type an order, challan, invoice or receipt number")).toBeTruthy();
    expect(within(dialog).getByText("Type a number, a material code or a name.")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
