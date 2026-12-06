import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

describe("lightweight database reads", () => {
  let directory: string;
  const previousDirectory = process.env.KRIS_DATA_DIR;
  let localDb: typeof import("@/lib/db/local").localDb;

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "kris-projection-"));
    process.env.KRIS_DATA_DIR = directory;
    ({ localDb } = await import("@/lib/db/local"));
  });

  afterAll(async () => {
    if (previousDirectory === undefined) delete process.env.KRIS_DATA_DIR;
    else process.env.KRIS_DATA_DIR = previousDirectory;
    await rm(directory, { recursive: true, force: true });
  });

  it("filters and sorts before projection, preserves metadata and excludes other owners", async () => {
    const own = localDb("owner-a");
    await own.insert("patient_cards", { title: "Earlier", status: "draft", version: 1, data: { private: "large payload" } });
    const newest = await own.insert("patient_cards", { title: "Latest", status: "draft", version: 2, data: { private: "large payload" } });
    await own.insert("patient_cards", { title: "Approved", status: "approved", version: 3 });
    await localDb("owner-b").insert("patient_cards", { title: "Other owner", status: "draft", version: 4 });

    const rows = await own.select("patient_cards", {
      columns: ["title"], where: { status: "draft" }, order: { col: "version" }, limit: 1,
    });
    expect(rows).toEqual([{ id: newest.id, owner_id: "owner-a", created_at: newest.created_at, updated_at: newest.updated_at, title: "Latest" }]);
    expect(await own.count("patient_cards", { status: "draft" })).toBe(2);
    expect((await own.get("patient_cards", newest.id))?.data).toEqual({ private: "large payload" });
  });

  it("projects Supabase requests without dropping tenant, search, order or limit constraints", async () => {
    const requests: URL[] = [];
    const client = createClient("https://example.supabase.co", "test-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (input) => {
        requests.push(new URL(String(input)));
        return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      } },
    });
    const { supabaseDb } = await import("@/lib/db/supabase");
    const db = supabaseDb(client, "owner-a");
    await db.select("patients", {
      columns: ["full_name", "id"], where: { archived_at: null },
      search: { cols: ["full_name", "phone"], q: "Anna" },
      order: { col: "updated_at" }, limit: 8,
    });
    const query = requests[0].searchParams;
    expect(query.get("select")).toBe("id,owner_id,created_at,updated_at,full_name");
    expect(query.get("owner_id")).toBe("eq.owner-a");
    expect(query.get("archived_at")).toBe("is.null");
    expect(query.get("or")).toBe("(full_name.ilike.%Anna%,phone.ilike.%Anna%)");
    expect(query.get("order")).toBe("updated_at.desc");
    expect(query.get("limit")).toBe("8");
    await db.select("patients");
    expect(requests[1].searchParams.get("select")).toBe("*");
  });
});
