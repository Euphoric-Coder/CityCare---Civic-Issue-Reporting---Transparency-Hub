const path = require("path");
const { buildSync } = require("esbuild");

function loadConvexModule(filePath) {
  const result = buildSync({
    entryPoints: [filePath],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    code
  );
  fn(mod.exports, require, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

const resourceConfig = loadConvexModule(
  path.join(__dirname, "../convex/lib/resourceConfig.js")
);
const resources = loadConvexModule(
  path.join(__dirname, "../convex/resources.js")
);
const fieldVisits = loadConvexModule(
  path.join(__dirname, "../convex/fieldVisits.js")
);

function makeInMemoryConvexCtx(seed = {}, authUserId = null) {
  let seq = 1;
  const tables = new Map();
  for (const [tbl, rows] of Object.entries(seed)) {
    const map = new Map();
    for (const r of rows) {
      map.set(r._id, { _creationTime: Date.now(), ...r });
    }
    tables.set(tbl, map);
  }
  const ensure = (tbl) => {
    if (!tables.has(tbl)) tables.set(tbl, new Map());
    return tables.get(tbl);
  };

  const db = {
    system: { get: async (id) => db.get(id) },
    get: async (id) => {
      for (const map of tables.values()) {
        if (map.has(id)) return { ...map.get(id) };
      }
      return null;
    },
    insert: async (tbl, doc) => {
      const id = `${tbl}_${seq++}`;
      ensure(tbl).set(id, { _id: id, _creationTime: Date.now(), ...doc });
      return id;
    },
    patch: async (id, fields) => {
      for (const map of tables.values()) {
        if (map.has(id)) {
          map.set(id, { ...map.get(id), ...fields });
          return;
        }
      }
      throw new Error(`Not found: ${id}`);
    },
    delete: async (id) => {
      for (const map of tables.values()) {
        if (map.has(id)) {
          map.delete(id);
          return;
        }
      }
    },
    query: (tbl) => {
      let rows = Array.from(ensure(tbl).values()).map((d) => ({ ...d }));
      let dir = "asc";
      const ordered = (arr) => (dir === "desc" ? [...arr].reverse() : [...arr]);
      const chain = {
        withIndex: (_name, cb) => {
          if (cb) {
            const ops = [];
            const q = {
              eq: (f, v) => {
                ops.push((d) => d[f] === v);
                return q;
              },
              gte: (f, v) => {
                ops.push((d) => typeof d[f] === "number" && d[f] >= v);
                return q;
              },
              lte: (f, v) => {
                ops.push((d) => typeof d[f] === "number" && d[f] <= v);
                return q;
              },
            };
            cb(q);
            rows = rows.filter((d) => ops.every((fn) => fn(d)));
          }
          return chain;
        },
        filter: (cb) => {
          const q = {
            field: (f) => (d) => d[f],
            eq: (a, b) => (d) => (typeof a === "function" ? a(d) : a) === (typeof b === "function" ? b(d) : b),
            and: (...parts) => (d) => parts.every((p) => (typeof p === "function" ? p(d) : Boolean(p))),
          };
          const pred = cb(q);
          rows = rows.filter((d) => (typeof pred === "function" ? pred(d) : Boolean(pred)));
          return chain;
        },
        order: (d) => {
          dir = d;
          return chain;
        },
        take: async (n) => ordered(rows).slice(0, n),
        collect: async () => ordered(rows),
        first: async () => ordered(rows)[0] ?? null,
        unique: async () => ordered(rows)[0] ?? null,
      };
      return chain;
    },
  };

  return {
    db,
    auth: authUserId ? { getUserIdentity: async () => ({ subject: authUserId }) } : undefined,
    storage: {
      generateUploadUrl: async () => "https://upload.convex.test/signed",
      getUrl: async (sid) => `https://storage.convex.test/${sid}`,
      delete: async (sid) => db.delete(sid),
    },
  };
}

describe("CityCare Web Convex V2.5 Resource Management Sync & E2E", () => {
  test("synced convex resources exports all City Admin, FO, UO, and Analytics handlers", () => {
    expect(resources.getResourceCatalogue).toBeDefined();
    expect(resources.getResourceInventory).toBeDefined();
    expect(resources.createResourceInventoryItem).toBeDefined();
    expect(resources.recordStockAdjustment).toBeDefined();
    expect(resources.getCityResourceTransactions).toBeDefined();
    expect(resources.getCityShortageEscalations).toBeDefined();
    expect(resources.resolveResourceShortageEscalation).toBeDefined();
    expect(resources.getAvailableResources).toBeDefined();
    expect(resources.getIssueResourceRecommendations).toBeDefined();
    expect(resources.createResourceRequest).toBeDefined();
    expect(resources.acknowledgeResourceReceipt).toBeDefined();
    expect(resources.recordResourceConsumption).toBeDefined();
    expect(resources.requestResourceReturn).toBeDefined();
    expect(resources.getUnitOfficerResourceRequests).toBeDefined();
    expect(resources.reviewResourceRequest).toBeDefined();
    expect(resources.reserveResources).toBeDefined();
    expect(resources.issueResources).toBeDefined();
    expect(resources.confirmResourceReturn).toBeDefined();
    expect(resources.escalateResourceShortage).toBeDefined();
    expect(resources.getResourceAnalytics).toBeDefined();
    expect(resourceConfig.RESOURCE_TYPE_VALUES).toContain("consumable_material");
    expect(resourceConfig.RESOURCE_TYPE_VALUES).toContain("manpower");
  });

  test("synced Section 30 E2E workflow reconciles 10 -> reserve 3 -> issue 3 -> consume 2 -> return 1 -> 8 available", async () => {
    const now = Date.now();
    const ctx = makeInMemoryConvexCtx({
      users: [
        { _id: "u_ca", fullName: "CA VNS", role: "city_admin", city: "Varanasi" },
        { _id: "u_uo", fullName: "Anita", role: "unit_officer", city: "Varanasi" },
        { _id: "u_fo", fullName: "Ravi", role: "field_officer", city: "Varanasi" },
        { _id: "u_cit", fullName: "Asha", role: "citizen", city: "Varanasi" },
      ],
      cityAdmins: [
        { _id: "ca_1", userId: "u_ca", city: "Varanasi", state: "UP", status: "approved", accountApproved: true },
      ],
      unitOfficers: [
        {
          _id: "uo_1",
          userId: "u_uo",
          fullName: "Anita",
          city: "Varanasi",
          state: "UP",
          department: "electricity",
          status: "approved",
          accountApproved: true,
          assignedFieldOfficers: ["fo_1"],
        },
      ],
      fieldOfficers: [
        {
          _id: "fo_1",
          userId: "u_fo",
          fullName: "Ravi",
          city: "Varanasi",
          state: "UP",
          department: "electricity",
          reportingUnitOfficerId: "uo_1",
          status: "approved",
          accountApproved: true,
          assignedIssueIds: ["iss_1"],
        },
      ],
      issues: [
        {
          _id: "iss_1",
          issueCode: "EL-WEB-01",
          title: "Streetlight repair",
          description: "Burned LED luminaires",
          category: "electricity",
          subcategory: ["Streetlight Repair"],
          priority: "high",
          status: "in_progress",
          city: "Varanasi",
          latitude: "25.3176",
          longitude: "82.9739",
          reportedBy: "u_cit",
          assignedUnitOfficer: "u_uo",
          assignedFieldOfficer: "u_fo",
          workCycle: 1,
          slaDeadline: now + 8 * 3600000,
          createdAt: now - 3600000,
        },
      ],
    });

    const { inventoryId } = await resources.createResourceInventoryItem._handler(ctx, {
      userId: "u_ca",
      name: "LED Streetlight 60W",
      code: "EL-LED-60",
      resourceCategory: "electrical",
      resourceType: "consumable_material",
      unit: "pieces",
      initialQuantity: 10,
      minStockThreshold: 2,
      storageLocation: "Sigra Depot",
      department: "electricity",
    });

    const { requestId } = await resources.createResourceRequest._handler(ctx, {
      userId: "u_fo",
      issueId: "iss_1",
      items: [
        {
          inventoryId,
          isCustomRequest: false,
          resourceName: "LED Streetlight 60W",
          resourceType: "consumable_material",
          resourceCategory: "electrical",
          unit: "pieces",
          requestedQuantity: 3,
        },
      ],
      justification: "Three streetlamp heads burnt",
    });

    await resources.reviewResourceRequest._handler(ctx, {
      userId: "u_uo",
      requestId,
      decision: "approve_all",
    });
    await resources.reserveResources._handler(ctx, { userId: "u_uo", requestId });
    await resources.issueResources._handler(ctx, {
      userId: "u_uo",
      requestId,
      collectionLocation: "Sigra Depot",
    });

    const reqDoc = await ctx.db.get(requestId);
    const itemId = reqDoc.items[0].itemId;
    await resources.acknowledgeResourceReceipt._handler(ctx, {
      userId: "u_fo",
      requestId,
      receipts: [{ itemId, receivedQuantity: 3 }],
    });

    // GPS check-in before on-site consumption
    await fieldVisits.checkInToIssue._handler(ctx, {
      userId: "u_fo",
      issueId: "iss_1",
      latitude: 25.3176,
      longitude: 82.9739,
      accuracy: 10,
      visitPurpose: "continue_work",
    });

    await resources.recordResourceConsumption._handler(ctx, {
      userId: "u_fo",
      requestId,
      itemId,
      consumedDelta: 2,
    });
    await resources.requestResourceReturn._handler(ctx, {
      userId: "u_fo",
      requestId,
      itemId,
      returnQuantity: 1,
      condition: "operational",
    });
    await resources.confirmResourceReturn._handler(ctx, {
      userId: "u_uo",
      requestId,
      itemId,
      returnedGoodQuantity: 1,
      damagedOrLostQuantity: 0,
      condition: "operational",
    });

    const finalInv = await ctx.db.get(inventoryId);
    expect(finalInv.availableQuantity).toBe(8);
    expect(finalInv.consumedQuantity).toBe(2);
    expect(finalInv.reservedQuantity).toBe(0);
    expect(finalInv.issuedQuantity).toBe(0);
    expect((await ctx.db.get(requestId)).status).toBe("completed");
  });

  test("synced V2.5.1 exports updateShortageEscalation, confirmResourceItemSourcing, structured no-ops & Section 19 partial escalation flow", async () => {
    expect(resources.updateShortageEscalation).toBeDefined();
    expect(resources.respondToEscalationAlternative).toBeDefined();
    expect(resources.confirmResourceItemSourcing).toBeDefined();
    expect(resourceConfig.SHORTAGE_ESCALATION_STATUS_VALUES).toContain("under_review");
    expect(resourceConfig.PARTIAL_APPROVAL_REASONS.length).toBeGreaterThan(0);

    const now = Date.now();
    const ctx = makeInMemoryConvexCtx({
      users: [
        { _id: "u_ca", fullName: "CA VNS", role: "city_admin", city: "Varanasi" },
        { _id: "u_uo", fullName: "Anita", role: "unit_officer", city: "Varanasi" },
        { _id: "u_fo", fullName: "Ravi", role: "field_officer", city: "Varanasi" },
        { _id: "u_cit", fullName: "Asha", role: "citizen", city: "Varanasi" },
      ],
      cityAdmins: [{ _id: "ca_1", userId: "u_ca", city: "Varanasi", state: "UP", status: "approved", accountApproved: true }],
      unitOfficers: [
        {
          _id: "uo_1",
          userId: "u_uo",
          fullName: "Anita",
          city: "Varanasi",
          state: "UP",
          department: "electricity",
          status: "approved",
          accountApproved: true,
          assignedFieldOfficers: ["fo_1"],
        },
      ],
      fieldOfficers: [
        {
          _id: "fo_1",
          userId: "u_fo",
          fullName: "Ravi",
          city: "Varanasi",
          state: "UP",
          department: "electricity",
          reportingUnitOfficerId: "uo_1",
          status: "approved",
          accountApproved: true,
          assignedIssueIds: ["iss_1"],
        },
      ],
      issues: [
        {
          _id: "iss_1",
          issueCode: "EL-WEB-02",
          title: "Main road lights",
          description: "Burned LED luminaires",
          category: "electricity",
          subcategory: ["Streetlight Repair"],
          priority: "high",
          status: "in_progress",
          city: "Varanasi",
          latitude: "25.3176",
          longitude: "82.9739",
          reportedBy: "u_cit",
          assignedUnitOfficer: "u_uo",
          assignedFieldOfficer: "u_fo",
          workCycle: 1,
          slaDeadline: now + 8 * 3600000,
          createdAt: now - 3600000,
        },
      ],
    });

    const { inventoryId } = await resources.createResourceInventoryItem._handler(ctx, {
      userId: "u_ca",
      name: "LED Streetlight 60W",
      code: "EL-LED-WEB",
      resourceCategory: "electrical",
      resourceType: "consumable_material",
      unit: "pieces",
      initialQuantity: 6,
      minStockThreshold: 2,
      storageLocation: "Sigra Depot",
      department: "electricity",
    });

    const { requestId } = await resources.createResourceRequest._handler(ctx, {
      userId: "u_fo",
      issueId: "iss_1",
      items: [
        {
          inventoryId,
          isCustomRequest: false,
          resourceName: "LED Streetlight 60W",
          resourceType: "consumable_material",
          resourceCategory: "electrical",
          unit: "pieces",
          requestedQuantity: 10,
        },
      ],
      justification: "Need 10 luminaires",
    });
    const reqDoc = await ctx.db.get(requestId);
    const itemId = reqDoc.items[0].itemId;

    await resources.reviewResourceRequest._handler(ctx, {
      userId: "u_uo",
      requestId,
      decision: "partial_approve",
      itemDecisions: [{ itemId, approvedQuantity: 6, awaitingQuantity: 4, decisionReason: "Insufficient inventory" }],
    });
    await resources.reserveResources._handler(ctx, { userId: "u_uo", requestId });
    const dupRes = await resources.reserveResources._handler(ctx, { userId: "u_uo", requestId });
    expect(dupRes.noOp).toBe(true);
    expect(dupRes.code).toBe("ALL_RESERVED");

    await resources.issueResources._handler(ctx, {
      userId: "u_uo",
      requestId,
      collectionLocation: "Sigra Depot",
    });
    expect((await ctx.db.get(requestId)).status).toBe("partially_issued");

    const esc = await resources.escalateResourceShortage._handler(ctx, {
      userId: "u_uo",
      requestId,
      inventoryId,
      resourceName: "LED Streetlight 60W",
      resourceType: "consumable_material",
      unit: "pieces",
      requiredQuantity: 10,
      availableQuantity: 0,
      shortfallQuantity: 4,
      affectedIssueIds: ["iss_1"],
      priority: "high",
      shortageExplanation: "4 remaining needed",
    });
    await resources.updateShortageEscalation._handler(ctx, {
      userId: "u_ca",
      escalationId: esc.escalationId,
      action: "acknowledge",
      note: "Procurement in progress",
    });
    expect((await ctx.db.get(esc.escalationId)).status).toBe("under_review");

    await resources.recordStockAdjustment._handler(ctx, {
      userId: "u_ca",
      inventoryId,
      adjustmentType: "add",
      quantity: 10,
      reason: "Batch arrived",
      replenishmentReference: "PO-99",
      associatedEscalationId: esc.escalationId,
    });
    await resources.reviewResourceRequest._handler(ctx, {
      userId: "u_uo",
      requestId,
      decision: "approve_remaining",
    });
    await resources.reserveResources._handler(ctx, { userId: "u_uo", requestId });
    await resources.issueResources._handler(ctx, {
      userId: "u_uo",
      requestId,
      collectionLocation: "Sigra Depot",
    });
    expect((await ctx.db.get(requestId)).status).toBe("issued");
    expect((await ctx.db.get(inventoryId)).availableQuantity).toBe(6);

    const analytics = await resources.getResourceAnalytics._handler(ctx, { requesterUserId: "u_ca" });
    expect(analytics.summary.partialApprovalRate).toBe(100);
    expect(analytics.summary.shortageEscalationsCount).toBe(1);
  });
});
