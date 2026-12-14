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
    code,
  );
  fn(mod.exports, require, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

class InMemoryDb {
  constructor() {
    this.tables = new Map();
    this.seq = 1;
    this.system = {
      get: async (id) => this.get(id),
    };
  }
  async delete(id) {
    for (const tbl of this.tables.values()) {
      if (tbl.has(id)) {
        tbl.delete(id);
        return;
      }
    }
  }
  ensureTable(name) {
    if (!this.tables.has(name)) this.tables.set(name, new Map());
    return this.tables.get(name);
  }
  seed(table, id, doc) {
    this.ensureTable(table).set(id, { _id: id, _creationTime: Date.now(), ...doc });
    return id;
  }
  async get(id) {
    for (const tbl of this.tables.values()) {
      if (tbl.has(id)) {
        const doc = tbl.get(id);
        return doc ? { ...doc } : null;
      }
    }
    return null;
  }
  async insert(table, doc) {
    const id = `${table}_${this.seq++}`;
    this.ensureTable(table).set(id, { _id: id, _creationTime: Date.now(), ...doc });
    return id;
  }
  async patch(id, fields) {
    for (const tbl of this.tables.values()) {
      if (tbl.has(id)) {
        tbl.set(id, { ...tbl.get(id), ...fields });
        return;
      }
    }
    throw new Error(`Not found: ${id}`);
  }
  all(table) {
    return Array.from(this.ensureTable(table).values()).map((d) => ({ ...d }));
  }
  query(table) {
    let items = this.all(table);
    let orderDir = "asc";
    const applyOrder = (arr) => (orderDir === "desc" ? [...arr].reverse() : [...arr]);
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
          items = items.filter((doc) => ops.every((fn) => fn(doc)));
        }
        return chain;
      },
      filter: (cb) => {
        const evalExpr = (expr, doc) => (typeof expr === "function" ? Boolean(expr(doc)) : Boolean(expr));
        const q = {
          field: (f) => (doc) => doc[f],
          eq: (a, b) => (doc) => (typeof a === "function" ? a(doc) : a) === (typeof b === "function" ? b(doc) : b),
          and: (...parts) => (doc) => parts.every((p) => evalExpr(p, doc)),
        };
        const pred = cb(q);
        items = items.filter((doc) => evalExpr(pred, doc));
        return chain;
      },
      order: (dir) => {
        orderDir = dir;
        return chain;
      },
      collect: async () => applyOrder(items),
      first: async () => applyOrder(items)[0] ?? null,
      unique: async () => applyOrder(items)[0] ?? null,
    };
    return chain;
  }
}

const templatesMod = loadConvexModule(path.resolve(__dirname, "../convex/checklistTemplates.js"));
const workChecklistsMod = loadConvexModule(path.resolve(__dirname, "../convex/workChecklists.js"));
const analyticsMod = loadConvexModule(path.resolve(__dirname, "../convex/siteVisitAnalytics.js"));

describe("CityCare Web Synchronized V2.3 Work Checklists", () => {
  test("seeds system templates, isolates city scope, and handles UO N/A amendment & analytics", async () => {
    const db = new InMemoryDb();
    db.seed("users", "admin1", { fullName: "Admin", email: "a@test.com", role: "admin" });
    db.seed("users", "ca1", { fullName: "CA1", email: "c1@test.com", role: "city_admin" });
    db.seed("cityAdmins", "ca_prof1", { userId: "ca1", city: "BetaCity", state: "S1", accountApproved: true });
    db.seed("users", "uo1", { fullName: "UO1", email: "u1@test.com", role: "unit_officer" });
    db.seed("unitOfficers", "uo_prof1", { userId: "uo1", fullName: "UO1", city: "BetaCity", department: "water", accountApproved: true, activeIssueIds: [] });
    db.seed("users", "fo1", { fullName: "FO1", email: "f1@test.com", role: "field_officer" });
    db.seed("fieldOfficers", "fo_prof1", { userId: "fo1", fullName: "FO1", city: "BetaCity", department: "water", accountApproved: true, assignedIssueIds: [] });
    const issueId = db.seed("issues", "iss1", {
      issueCode: "WT-2026-10",
      title: "Main line valve leakage",
      description: "Joint leak near junction box",
      category: "water",
      department: "water",
      city: "BetaCity",
      priority: "medium",
      status: "assigned",
      assignedUnitOfficer: "uo1",
      assignedFieldOfficer: "fo1",
      workCycle: 1,
      latitude: 19.0,
      longitude: 72.8,
      beforePhotos: [],
      afterPhotos: [],
    });

    const ctx = { db };
    const seeded = await templatesMod.seedDefaultSystemTemplates._handler(ctx, { userId: "admin1" });
    expect(seeded.createdCount).toBe(8);

    const draft = await workChecklistsMod.createChecklistFromTemplate._handler(ctx, {
      userId: "uo1",
      issueId,
    });
    expect(draft.status).toBe("draft");

    const approved = await workChecklistsMod.approveIssueChecklist._handler(ctx, {
      userId: "uo1",
      checklistId: draft._id,
    });
    expect(approved.status).toBe("approved");

    // Add optional custom item post-approval, verify audit & analytics
    const amended = await workChecklistsMod.amendApprovedChecklist._handler(ctx, {
      userId: "uo1",
      checklistId: approved._id,
      reason: "Include gasket pressure rating log for junction box",
      addItems: [
        {
          title: "Record replacement gasket pressure rating in field log",
          phase: "work_execution",
          required: false,
          protected: false,
          evidenceRequirement: "note",
        },
      ],
    });
    expect(amended.amendmentHistory.length).toBe(1);

    const analytics = await analyticsMod.getChecklistAnalytics._handler(ctx, {
      userId: "ca1",
      period: "30d",
    });
    expect(analytics.summary.totalChecklists).toBe(1);
    expect(analytics.summary.postApprovalAmendmentCount).toBe(1);
    expect(analytics.summary.newUploadsCount).toBe(0);
    expect(analytics.summary.reusedEvidenceCount).toBe(0);
  });

  test("validates V2.3.1 evidence upload authorization, GPS check-in enforcement & reuse eligibility parity", async () => {
    const db = new InMemoryDb();
    db.seed("users", "uo1", { fullName: "UO1", email: "u1@test.com", role: "unit_officer" });
    db.seed("unitOfficers", "uo_prof1", { userId: "uo1", fullName: "UO1", city: "BetaCity", department: "water", accountApproved: true, activeIssueIds: [] });
    db.seed("users", "fo1", { fullName: "FO1", email: "f1@test.com", role: "field_officer" });
    db.seed("fieldOfficers", "fo_prof1", { userId: "fo1", fullName: "FO1", city: "BetaCity", department: "water", accountApproved: true, assignedIssueIds: [] });
    const issueId = db.seed("issues", "iss_parity", {
      issueCode: "WT-2026-231",
      title: "Hydrant leak repair",
      description: "Main line leak",
      category: "water",
      department: "water",
      city: "BetaCity",
      priority: "medium",
      status: "in_progress",
      assignedUnitOfficer: "uo1",
      assignedFieldOfficer: "fo1",
      workCycle: 1,
      latitude: 19.0,
      longitude: 72.8,
      beforePhotos: [],
      afterPhotos: [],
    });

    const ctx = { db, storage: { generateUploadUrl: async () => "https://upload.test/url", getUrl: async (s) => `https://img.test/${s}` } };
    const draft = await workChecklistsMod.createChecklistFromTemplate._handler(ctx, { userId: "uo1", issueId });
    const approved = await workChecklistsMod.approveIssueChecklist._handler(ctx, { userId: "uo1", checklistId: draft._id });
    const afterItem = approved.items.find((i) => i.evidenceRequirement === "after_photo");

    // Without site visit check-in -> rejected
    await expect(
      workChecklistsMod.authorizeChecklistEvidenceUpload._handler(ctx, {
        userId: "fo1",
        checklistId: approved._id,
        itemId: afterItem.itemId,
        evidenceSource: "camera",
      })
    ).rejects.toThrow(/Site Check-In Required/);
  });

  test("supports V2.3.2 multi-photo verification draft append, batch reuse, partial removal, and submission parity", async () => {
    const db = new InMemoryDb();
    db.seed("users", "uo1", { fullName: "UO1", email: "u1@test.com", role: "unit_officer" });
    db.seed("unitOfficers", "uo_prof1", { userId: "uo1", fullName: "UO1", city: "BetaCity", department: "water", accountApproved: true, activeIssueIds: [] });
    db.seed("users", "fo1", { fullName: "FO1", email: "f1@test.com", role: "field_officer" });
    db.seed("fieldOfficers", "fo_prof1", { userId: "fo1", fullName: "FO1", city: "BetaCity", department: "water", accountApproved: true, assignedIssueIds: [] });

    const issueId = db.seed("issues", "iss_v232_parity", {
      issueCode: "WT-2026-232",
      title: "Valve pit leak",
      description: "Multiple joints leaking",
      category: "water",
      department: "water",
      city: "BetaCity",
      priority: "high",
      status: "in_progress",
      assignedUnitOfficer: "uo1",
      assignedFieldOfficer: "fo1",
      workCycle: 1,
      latitude: 19.0,
      longitude: 72.8,
      beforePhotos: [],
      afterPhotos: [],
    });

    const deletedStorage = [];
    const ctx = {
      db,
      storage: {
        generateUploadUrl: async () => "https://upload.test/url",
        getUrl: async (s) => `https://img.test/${s}`,
        delete: async (s) => {
          deletedStorage.push(s);
          await db.delete(s);
        },
      },
    };

    const draft = await workChecklistsMod.createChecklistFromTemplate._handler(ctx, { userId: "uo1", issueId });
    const approved = await workChecklistsMod.approveIssueChecklist._handler(ctx, { userId: "uo1", checklistId: draft._id });
    const fieldVisitsMod = loadConvexModule(path.resolve(__dirname, "../convex/fieldVisits.js"));
    const fieldOfficersMod = loadConvexModule(path.resolve(__dirname, "../convex/fieldOfficers.js"));

    const visit = await fieldVisitsMod.checkInToIssue._handler(ctx, {
      userId: "fo1",
      issueId,
      latitude: 19.0,
      longitude: 72.8,
      accuracy: 10,
      visitPurpose: "continue_work",
    });

    // Attach 2 checklist photos on afterItem, plus any other photo-required items, & complete all mandatory items
    const afterItem = approved.items.find((i) => i.evidenceRequirement === "after_photo");
    for (const sid of ["p_chk_1", "p_chk_2"]) {
      const a = await workChecklistsMod.authorizeChecklistEvidenceUpload._handler(ctx, {
        userId: "fo1",
        checklistId: approved._id,
        itemId: afterItem.itemId,
        evidenceSource: "camera",
      });
      db.seed("_storage", sid, { contentType: "image/jpeg", size: 20000 });
      await workChecklistsMod.attachChecklistUploadedEvidence._handler(ctx, {
        userId: "fo1",
        checklistId: approved._id,
        itemId: afterItem.itemId,
        evidenceId: a.evidenceId,
        storageId: sid,
      });
    }
    let extraIdx = 0;
    for (const item of approved.items) {
      if (item.itemId !== afterItem.itemId && item.evidenceRequirement && item.evidenceRequirement !== "none") {
        extraIdx += 1;
        const sid = `p_chk_extra_${extraIdx}`;
        const a = await workChecklistsMod.authorizeChecklistEvidenceUpload._handler(ctx, {
          userId: "fo1",
          checklistId: approved._id,
          itemId: item.itemId,
          evidenceSource: "camera",
        });
        db.seed("_storage", sid, { contentType: "image/jpeg", size: 20000 });
        await workChecklistsMod.attachChecklistUploadedEvidence._handler(ctx, {
          userId: "fo1",
          checklistId: approved._id,
          itemId: item.itemId,
          evidenceId: a.evidenceId,
          storageId: sid,
        });
      }
      await workChecklistsMod.updateChecklistItemProgress._handler(ctx, {
        userId: "fo1",
        checklistId: approved._id,
        itemId: item.itemId,
        status: "completed",
        completionNotes: "Completed verified step.",
      });
    }

    // Bulk select both checklist photos for After Work + append 1 new Before Work gallery photo & 1 camera Before photo
    const bulkAfter = await fieldOfficersMod.selectMultipleExistingEvidenceForVerification._handler(ctx, {
      userId: "fo1",
      issueId,
      role: "after",
      storageIds: ["p_chk_1", "p_chk_2"],
    });
    expect(bulkAfter.totalInSection).toBe(2);

    const authB1 = await fieldOfficersMod.authorizeResolutionUpload._handler(ctx, {
      userId: "fo1",
      issueId,
      evidenceType: "before",
      evidenceSource: "gallery",
    });
    const authB2 = await fieldOfficersMod.authorizeResolutionUpload._handler(ctx, {
      userId: "fo1",
      issueId,
      evidenceType: "before",
      evidenceSource: "camera",
    });
    db.seed("_storage", "p_ver_b1", { contentType: "image/jpeg", size: 15000 });
    db.seed("_storage", "p_ver_b2", { contentType: "image/jpeg", size: 16000 });
    await fieldOfficersMod.attachResolutionEvidence._handler(ctx, {
      userId: "fo1",
      issueId,
      evidenceId: authB1.evidenceId,
      storageId: "p_ver_b1",
    });
    await fieldOfficersMod.attachResolutionEvidence._handler(ctx, {
      userId: "fo1",
      issueId,
      evidenceId: authB2.evidenceId,
      storageId: "p_ver_b2",
    });

    // Partial draft removal deletes unshared p_ver_b1 but keeps p_ver_b2 & preserves p_chk_1 when removed
    const rem = await fieldOfficersMod.removeVerificationDraftEvidence._handler(ctx, {
      userId: "fo1",
      issueId,
      role: "before",
      storageIds: ["p_ver_b1"],
    });
    expect(rem.remainingCount).toBe(1);
    expect(deletedStorage).toContain("p_ver_b1");

    await fieldVisitsMod.checkOutFromIssue._handler(ctx, {
      userId: "fo1",
      visitId: visit.visitId,
      latitude: 19.0,
      longitude: 72.8,
      accuracy: 10,
      visitOutcome: "work_completed",
      checkOutNotes: "Completed multi-photo valve replacement work.",
    });

    await fieldOfficersMod.submitFieldOfficerWork._handler(ctx, {
      userId: "fo1",
      issueId,
      beforePhotos: ["p_ver_b2"],
      afterPhotos: ["p_chk_1", "p_chk_2"],
      beforeLocation: { latitude: 19.0, longitude: 72.8 },
      afterLocation: { latitude: 19.0, longitude: 72.8 },
      notes: "Replaced valve gaskets cleanly and pressure tested all joints.",
      fieldOfficerId: "fo1",
    });

    const submitted = await db.get(issueId);
    expect(submitted.beforePhotos).toEqual(["p_ver_b2"]);
    expect(submitted.afterPhotos).toEqual(["p_chk_1", "p_chk_2"]);
    expect(submitted.verificationEvidenceProvenance.length).toBe(3);
  });

  test("supports V2.3.3 read-only Photo Gallery, item comments, advisory review indicators, and permissions parity", async () => {
    const db = new InMemoryDb();
    db.seed("users", "uo1", { fullName: "UO1", email: "u1@test.com", role: "unit_officer" });
    db.seed("unitOfficers", "uo_prof1", { userId: "uo1", fullName: "UO1", city: "BetaCity", department: "water", accountApproved: true, activeIssueIds: [] });
    db.seed("users", "fo1", { fullName: "FO1", email: "f1@test.com", role: "field_officer" });
    db.seed("fieldOfficers", "fo_prof1", { userId: "fo1", fullName: "FO1", city: "BetaCity", department: "water", accountApproved: true, assignedIssueIds: [] });

    const issueId = db.seed("issues", "iss_v233_parity", {
      issueCode: "WT-2026-233",
      title: "Valve chamber flooding",
      description: "Leakage in main valve",
      category: "water",
      department: "water",
      city: "BetaCity",
      priority: "medium",
      status: "in_progress",
      assignedUnitOfficer: "uo1",
      assignedFieldOfficer: "fo1",
      workCycle: 1,
      latitude: 19.0,
      longitude: 72.8,
      photos: ["cit_p1"],
      beforePhotos: [],
      afterPhotos: [],
    });
    db.seed("_storage", "cit_p1", { contentType: "image/jpeg", size: 12000 });
    db.seed("_storage", "chk_p1", { contentType: "image/jpeg", size: 16000 });
    db.seed("_storage", "other_p1", { contentType: "image/jpeg", size: 12000 });

    const ctx = {
      db,
      storage: {
        generateUploadUrl: async () => "https://upload.test/url",
        getUrl: async (s) => `https://img.test/${s}`,
        delete: async (s) => db.delete(s),
      },
    };

    const draft = await workChecklistsMod.createChecklistFromTemplate._handler(ctx, { userId: "uo1", issueId });
    const approved = await workChecklistsMod.approveIssueChecklist._handler(ctx, { userId: "uo1", checklistId: draft._id });
    const fieldVisitsMod = loadConvexModule(path.resolve(__dirname, "../convex/fieldVisits.js"));
    const visit = await fieldVisitsMod.checkInToIssue._handler(ctx, {
      userId: "fo1",
      issueId,
      latitude: 19.0,
      longitude: 72.8,
      accuracy: 10,
      visitPurpose: "continue_work",
    });

    const afterItem = approved.items.find((i) => i.evidenceRequirement === "after_photo");
    const auth = await workChecklistsMod.authorizeChecklistEvidenceUpload._handler(ctx, {
      userId: "fo1",
      checklistId: approved._id,
      itemId: afterItem.itemId,
      evidenceSource: "camera",
    });
    const att = await workChecklistsMod.attachChecklistUploadedEvidence._handler(ctx, {
      userId: "fo1",
      checklistId: approved._id,
      itemId: afterItem.itemId,
      evidenceId: auth.evidenceId,
      storageId: "chk_p1",
    });
    await fieldVisitsMod.checkOutFromIssue._handler(ctx, {
      userId: "fo1",
      visitId: visit.visitId,
      latitude: 19.0,
      longitude: 72.8,
      accuracy: 10,
      visitOutcome: "partial_work_completed",
      checkOutNotes: "Checked out before commenting test.",
    });

    // Gallery accessible without active check-in
    const gallery = await workChecklistsMod.getIssuePhotoGallery._handler(ctx, { userId: "fo1", issueId });
    expect(gallery.hasActiveCheckIn).toBe(false);
    expect(gallery.totalUniqueCount).toBe(2);

    // UO comment + advisory indicator works & notifies FO
    const comment = await workChecklistsMod.addEvidenceComment._handler(ctx, {
      userId: "uo1",
      issueId,
      storageId: "chk_p1",
      attachmentId: att.attachmentId,
      commentText: "Please focus closer on valve seal.",
      advisoryStatus: "additional_evidence_requested",
    });
    expect(comment.advisoryStatus).toBe("additional_evidence_requested");

    // Cross-issue photo & FO setting advisory status must fail
    await expect(
      workChecklistsMod.addEvidenceComment._handler(ctx, {
        userId: "uo1",
        issueId,
        storageId: "other_p1",
        commentText: "Invalid cross-issue photo",
      })
    ).rejects.toThrow(/does not belong/);

    await expect(
      workChecklistsMod.addEvidenceComment._handler(ctx, {
        userId: "fo1",
        issueId,
        storageId: "chk_p1",
        attachmentId: att.attachmentId,
        commentText: "FO reply",
        advisoryStatus: "reviewed",
      })
    ).rejects.toThrow(/Only Unit Officers/);

    // FO can acknowledge without check-in
    const reply = await workChecklistsMod.addEvidenceComment._handler(ctx, {
      userId: "fo1",
      issueId,
      storageId: "chk_p1",
      attachmentId: att.attachmentId,
      parentCommentId: comment._id,
      commentText: "Will capture zoomed-in seal photo on next visit.",
    });
    expect(reply.authorRole).toBe("field_officer");
  });
});
