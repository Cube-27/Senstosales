// SPEC-07 PR 1: route mounting from the route table, the codecs at the boundary and the one error shape.
import { ApiError, zErrorBody, zGstPct, zMoney, zQty } from "@senstosales/schemas";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import {
  AuthError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PayloadTooLargeError,
  UnsupportedMediaTypeError,
  ValidationError,
} from "../src/errors.ts";
import { ID, json, testApp } from "./helpers.ts";

const nine = z.decode(zGstPct, "9");
const buyerWire = { unitName: "Unit A", state: "State B", stateCode: "09", gstin: null };

const zInvalidInput = zErrorBody.extend({
  code: z.literal("invalid-input"),
  details: z.object({ fields: z.array(z.object({ path: z.string(), message: z.string().min(1) })) }),
});

/** A 400 body that names the invalid fields. */
const invalidInput = async (res: Response) => zInvalidInput.parse(await res.json());

describe("mounting from the route table", () => {
  it("decodes the body through the codecs and encodes the response", async () => {
    let seen: unknown;
    const { send } = testApp({
      "settings.update": ({ body }) => {
        seen = body;
        return body;
      },
    });
    const res = await send("/api/settings", json("PUT", { cgstPct: "9", sgstPct: "2.5", preferences: { a: "b" } }));
    expect(res.status).toBe(200);
    expect(seen).toEqual({ cgstPct: 900000, sgstPct: 250000, preferences: { a: "b" } });
    expect(await res.json()).toEqual({ cgstPct: "9", sgstPct: "2.5", preferences: { a: "b" } });
  });

  it("round-trips through the typed client", async () => {
    const { client } = testApp({ "settings.get": () => ({ cgstPct: nine, sgstPct: nine, preferences: {} }) });
    const settings = await client.request("settings.get");
    expect(settings).toEqual({ cgstPct: 900000, sgstPct: 900000, preferences: {} });
  });

  it("passes path ids to the handler", async () => {
    const { client } = testApp({ "buyers.update": ({ params, body }) => ({ id: params.id, ...body }) });
    const buyer = await client.request("buyers.update", { params: { id: ID }, body: buyerWire });
    expect(buyer).toEqual({ id: ID, ...buyerWire });
  });

  it("fills query defaults and reads repeated keys as an array", async () => {
    let seen: unknown;
    const { send } = testApp({
      "search.query": ({ query }) => {
        seen = query;
        return [];
      },
    });
    await send("/api/search?q=abc&types=po&types=dc&valueMin=10.5");
    expect(seen).toEqual({ q: "abc", types: ["po", "dc"], valueMin: z.decode(zMoney, "10.5") });
    await send("/api/search?q=abc&types=po");
    expect(seen).toEqual({ q: "abc", types: ["po"] });
  });

  it("applies list defaults", async () => {
    let seen: unknown;
    const { send } = testApp({
      "po.list": ({ query }) => {
        seen = query;
        return { items: [], total: 0 };
      },
    });
    const res = await send("/api/po");
    expect(await res.json()).toEqual({ items: [], total: 0 });
    expect(seen).toEqual({ page: 1, pageSize: 10, dir: "asc" });
  });

  it("sends a download with its legacy file name", async () => {
    const { send, client } = testApp({
      "invoice.export": () => ({ fileName: "Invoices 2024-25.xlsx", bytes: new Uint8Array([1, 2, 3]) }),
    });
    const res = await send("/api/invoice/export");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(res.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''Invoices%202024-25.xlsx");
    const download = await client.request("invoice.export");
    expect(download).toEqual({ fileName: "Invoices 2024-25.xlsx", bytes: new Uint8Array([1, 2, 3]) });
  });

  it.each([
    ["DC_7.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["Invoices.csv", "text/csv; charset=utf-8"],
    ["download", "application/octet-stream"],
  ])("types a download named %s as %s", async (fileName, contentType) => {
    const { send } = testApp({ "invoice.export": () => ({ fileName, bytes: new Uint8Array([1]) }) });
    expect((await send("/api/invoice/export")).headers.get("content-type")).toBe(contentType);
  });

  it("streams a download's chunks, pulling each only as the body is read (INV-99)", async () => {
    const pulled: string[] = [];
    async function* chunks() {
      for (const chunk of ["a,b\r\n", "1,2\r\n"]) {
        pulled.push(chunk);
        yield chunk;
      }
      yield new Uint8Array([51]);
    }
    const { send } = testApp({ "invoice.export": () => ({ fileName: "List.csv", chunks: chunks() }) });
    const res = await send("/api/invoice/export");
    expect(res.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''List.csv");
    expect(pulled).toEqual([]);
    expect(await res.text()).toBe("a,b\r\n1,2\r\n3");
  });

  it("joins a download's small pieces into chunks of at least 64 KB, the last one shorter (N-PERF-REC)", async () => {
    async function* chunks() {
      for (let i = 0; i < 100; i++) yield "x".repeat(1000);
    }
    const { send } = testApp({ "invoice.export": () => ({ fileName: "List.csv", chunks: chunks() }) });
    const sizes: number[] = [];
    for await (const chunk of (await send("/api/invoice/export")).body!) sizes.push(chunk.length);
    expect(sizes).toEqual([66_000, 34_000]);
  });

  // SPEC-13 §4.3: an error mid-stream fails the download instead of ending it as a short file.
  it("fails the body when the source fails mid-stream", async () => {
    async function* chunks() {
      yield "a,b\r\n";
      throw new Error("page failed");
    }
    const { send } = testApp({ "invoice.export": () => ({ fileName: "List.csv", chunks: chunks() }) });
    const res = await send("/api/invoice/export");
    expect(res.status).toBe(200);
    await expect(res.text()).rejects.toThrow("page failed");
  });

  it("closes the source when the client stops reading", async () => {
    let closed = false;
    async function* chunks() {
      try {
        for (;;) yield "row\r\n";
      } finally {
        closed = true;
      }
    }
    const { send } = testApp({ "invoice.export": () => ({ fileName: "List.csv", chunks: chunks() }) });
    const reader = (await send("/api/invoice/export")).body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(closed).toBe(true);
  });

  it("mounts in route-table order, so a fixed segment wins over an id whatever the handler order", async () => {
    const { send } = testApp({
      "po.detail": () => {
        throw new NotFoundError("po-not-found", "Not found.");
      },
      "po.stats": () => ({
        count: 2,
        poValue: z.decode(zMoney, "0"),
        dspQty: z.decode(zQty, "0"),
        rejQty: z.decode(zQty, "0"),
      }),
    });
    const res = await send("/api/po/stats");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 2, poValue: "0", dspQty: "0", rejQty: "0" });
  });

  it("does not answer a route with no handler", async () => {
    const { send } = testApp({});
    const res = await send("/api/buyers");
    expect(res.status).toBe(404);
  });
});

describe("validation errors (400)", () => {
  const { send } = testApp({
    "buyers.create": ({ body }) => ({ id: ID, ...body }),
    "buyers.update": ({ params, body }) => ({ id: params.id, ...body }),
    "po.list": () => ({ items: [], total: 0 }),
  });

  it("names each invalid field by its path", async () => {
    const res = await send("/api/buyers", json("POST", { unitName: 5, state: null, stateCode: null }));
    expect(res.status).toBe(400);
    const body = await invalidInput(res);
    expect(body.message).toBe("Some details are missing or not valid.");
    expect(body.details.fields.map((f) => f.path)).toEqual(["body.unitName", "body.gstin"]);
  });

  it("refuses a malformed path id", async () => {
    const res = await send("/api/buyers/not-an-id", json("PUT", buyerWire));
    expect(res.status).toBe(400);
    expect((await invalidInput(res)).details.fields.map((f) => f.path)).toEqual(["params.id"]);
  });

  it("refuses an unknown sort column and a bad page size", async () => {
    const res = await send("/api/po?sort=secret&pageSize=7");
    expect(res.status).toBe(400);
    const paths = (await invalidInput(res)).details.fields.map((f) => f.path);
    expect(paths).toEqual(["query.pageSize", "query.sort"]);
  });

  it("refuses a body that is not JSON", async () => {
    const res = await send("/api/buyers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: "bad-json", message: "The request could not be read." });
  });

  it("does not echo the values it refused", async () => {
    const res = await send("/api/buyers", json("POST", { ...buyerWire, unitName: { pw: "hunter2-value" } }));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("hunter2-value");
  });
});

describe("errors use one body shape", () => {
  it.each([
    [new ValidationError("bad-thing", "That is not valid."), 400, { code: "bad-thing", message: "That is not valid." }],
    [new AuthError("login-required", "Please log in."), 401, { code: "login-required", message: "Please log in." }],
    [new ForbiddenError("not-allowed", "No."), 403, { code: "not-allowed", message: "No." }],
    [new NotFoundError("po-not-found", "Not found."), 404, { code: "po-not-found", message: "Not found." }],
    [
      new ConflictError("dc-number-taken", "DC 12 already exists in 2024-25.", { number: "12" }),
      409,
      { code: "dc-number-taken", message: "DC 12 already exists in 2024-25.", details: { number: "12" } },
    ],
    [new PayloadTooLargeError("too-large", "Too large."), 413, { code: "too-large", message: "Too large." }],
    [new UnsupportedMediaTypeError("json-only", "Send JSON."), 415, { code: "json-only", message: "Send JSON." }],
  ])("%s answers its status with { code, message, details? }", async (error, status, body) => {
    const { send } = testApp({
      "buyers.list": () => {
        throw error;
      },
    });
    const res = await send("/api/buyers");
    expect(res.status).toBe(status);
    expect(await res.json()).toStrictEqual(body);
  });

  it("the client reads the same shape", async () => {
    const { client } = testApp({
      "buyers.list": () => {
        throw new NotFoundError("buyer-not-found", "This buyer was not found.");
      },
    });
    const err = await client.request("buyers.list").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, body: { code: "buyer-not-found", message: "This buyer was not found." } });
  });

  it("an unexpected failure is a plain 500 and is logged, without its message in the body", async () => {
    const { send, logger } = testApp({
      "buyers.list": () => {
        throw new Error("SQLITE_BUSY: internal detail");
      },
    });
    const res = await send("/api/buyers");
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ code: "internal", message: "Something went wrong. Please try again." });
    expect(text).not.toContain("SQLITE_BUSY");
    expect(logger.lines).toHaveLength(1);
    expect(logger.lines[0]).toMatchObject({
      level: "error",
      message: "request failed",
      fields: { method: "GET", path: "/api/buyers", error: "Error: SQLITE_BUSY: internal detail" },
    });
  });

  it.each([
    ["database or disk is full", "disk-full", "The disk is full. Free some space, then try again. Nothing was saved."],
    [
      "attempt to write a readonly database",
      "read-only",
      "SenstoSales cannot write to its data folder. Restart the PC, then try again.",
    ],
  ])("a save refused with '%s' says what to do", async (error, code, message) => {
    const { send } = testApp({
      "buyers.list": () => {
        throw new Error(error);
      },
    });
    const res = await send("/api/buyers");
    expect([res.status, await res.json()]).toEqual([500, { code, message }]);
  });

  it("an unknown API path is a 404 in the same shape", async () => {
    const { send } = testApp();
    const res = await send("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "not-found", message: "This page or item was not found." });
  });
});
