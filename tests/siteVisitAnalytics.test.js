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

class InMemoryConvexDb {
  constructor() {
    this.tables = new Map();
  }
  ensureTable(name) {
    if (!this.tables.has(name)) this.tables.set(name, new Map());
    return this.tables.get(name);
  }
  seed(table, id, doc) {
    this.ensureTable(table).set(id, {
      _id: id,
      _creationTime: Date.now(),
      ...doc,
    });
    return id;
  }
  async get(id) {
    for (const tbl of this.tables.values()) {
      if (tbl.has(id)) {
        const d = tbl.get(id);
        return d ? { ...d } : null;
      }
    }
    return null;
  }
  all(table) {
    return Array.from(this.ensureTable(table).values()).map((d) => ({ ...d }));
  }
  query(table) {
    let items = this.all(table);
    let orderDir = "asc";
    const applyOrder = (arr) =>
      orderDir === "desc" ? [...arr].reverse() : [...arr];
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
            gt: (f, v) => {
              ops.push((d) => typeof d[f] === "number" && d[f] > v);
              return q;
            },
            lte: (f, v) => {
              ops.push((d) => typeof d[f] === "number" && d[f] <= v);
              return q;
            },
            lt: (f, v) => {
              ops.push((d) => typeof d[f] === "number" && d[f] < v);
              return q;
            },
          };
          cb(q);
          items = items.filter((d) => ops.every((fn) => fn(d)));
        }
        return chain;
      },
      order: (dir) => {
        orderDir = dir;
        return chain;
      },
      collect: async () => applyOrder(items),
      first: async () => applyOrder(items)[0] ?? null,
      unique: async () => {
        const res = applyOrder(items);
        if (res.length > 1)
          throw new Error(`Expected unique, got ${res.length}`);
        return res[0] ?? null;
      },
    };
    return chain;
  }
}

function createCtx(db, subject) {
  return {
    db,
    auth: {
      getUserIdentity: async () => (subject ? { subject } : null),
    },
  };
}

function seedBaseActors(db) {
  db.seed("users", "user_fo1", {
    role: "field_officer",
    fullName: "Rohan Sharma",
  });
  db.seed("users", "user_uo1", {
    role: "unit_officer",
    fullName: "Ankit Tripathi",
  });
  db.seed("users", "user_ca1", {
    role: "city_admin",
    fullName: "City Admin VNS",
  });
  db.seed("users", "user_admin", { role: "admin", fullName: "System Admin" });
  db.seed("users", "user_citizen", { role: "citizen", fullName: "Citizen" });

  db.seed("unitOfficers", "uo_1", {
    userId: "user_uo1",
    fullName: "Ankit Tripathi",
    city: "Varanasi",
    department: "road",
    accountApproved: true,
    assignedFieldOfficers: ["fo_1"],
  });
  db.seed("fieldOfficers", "fo_1", {
    userId: "user_fo1",
    fullName: "Rohan Sharma",
    city: "Varanasi",
    department: "road",
    reportingUnitOfficerId: "uo_1",
    accountApproved: true,
  });
  db.seed("cityAdmins", "ca_1", {
    userId: "user_ca1",
    fullName: "City Admin VNS",
    city: "Varanasi",
    state: "Uttar Pradesh",
  });
}

const webAnalytics = loadConvexModule(
  path.resolve(__dirname, "../convex/siteVisitAnalytics.js"),
);
const mobileAnalyticsPath = path.resolve(
  __dirname,
  "../../CityCareMobile/convex/siteVisitAnalytics.ts",
);
const mobileAnalytics = loadConvexModule(mobileAnalyticsPath);

describe("CityCare Web & Cross-Repo Parity – V2.2 Site Visit Analytics", () => {
  test("Manual 4-visit scenario matches identical totals across Web JS and Mobile TS", async () => {
    const db = new InMemoryConvexDb();
    seedBaseActors(db);
    const now = Date.now();
    const min = 60000;

    db.seed("issues", "issue_1", {
      issueCode: "EL-JQH4W1",
      category: "road",
      department: "road",
      city: "Varanasi",
      status: "resolved",
      resolvedAt: now - 5 * min,
      assignedUnitOfficer: "user_uo1",
      assignedFieldOfficer: "user_fo1",
      workCycle: 1,
    });

    db.seed("fieldVisits", "v1", {
      issueId: "issue_1",
      fieldOfficerId: "fo_1",
      fieldOfficerUserId: "user_fo1",
      checkInTime: now - 300 * min,
      checkOutTime: now - 255 * min,
      duration: 45 * min,
      checkInLatitude: 25.282,
      checkInLongitude: 82.996,
      checkInDistance: 32,
      checkOutDistance: 26,
      initialVisitPurpose: "site_inspection",
      visitPurpose: "site_inspection",
      visitOutcome: "inspection_completed",
      status: "completed",
      verificationStatus: "verified",
      workCycle: 1,
    });
    db.seed("fieldVisits", "v2", {
      issueId: "issue_1",
      fieldOfficerId: "fo_1",
      fieldOfficerUserId: "user_fo1",
      checkInTime: now - 240 * min,
      checkOutTime: now - 233 * min,
      duration: 7 * min,
      checkInDistance: 900,
      checkOutDistance: 900,
      initialVisitPurpose: "resource_assessment",
      visitPurpose: "resource_assessment",
      visitOutcome: "assessment_completed",
      status: "completed",
      verificationStatus: "requires_review",
      isExceptionVisit: true,
      exceptionReviewStatus: "approved",
      checkInExceptionReview: {
        status: "approved",
        requestedAt: now - 240 * min,
        reviewedAt: now - 236 * min,
      },
      checkOutExceptionReview: {
        status: "approved",
        requestedAt: now - 233 * min,
        reviewedAt: now - 231 * min,
      },
      workCycle: 1,
    });
    db.seed("fieldVisits", "v3", {
      issueId: "issue_1",
      fieldOfficerId: "fo_1",
      fieldOfficerUserId: "user_fo1",
      checkInTime: now - 180 * min,
      checkOutTime: now - 120 * min,
      duration: 60 * min,
      checkInDistance: 20,
      checkOutDistance: 25,
      initialVisitPurpose: "start_work",
      visitPurpose: "start_work",
      visitOutcome: "partial_work_completed",
      status: "completed",
      verificationStatus: "verified",
      workCycle: 1,
    });
    db.seed("fieldVisits", "v4", {
      issueId: "issue_1",
      fieldOfficerId: "fo_1",
      fieldOfficerUserId: "user_fo1",
      checkInTime: now - 100 * min,
      checkOutTime: now - 10 * min,
      duration: 90 * min,
      checkInDistance: 15,
      checkOutDistance: 18,
      initialVisitPurpose: "continue_work",
      visitPurpose: "continue_work",
      visitOutcome: "work_completed",
      status: "completed",
      verificationStatus: "verified",
      workCycle: 1,
    });

    const ctx = createCtx(db);
    const webCity = await webAnalytics.getCitySiteVisitAnalytics._handler(ctx, {
      cityAdminUserId: "user_ca1",
      period: "30d",
    });
    const mobCity = await mobileAnalytics.getCitySiteVisitAnalytics._handler(
      ctx,
      {
        cityAdminUserId: "user_ca1",
        period: "30d",
      },
    );

    expect(webCity.summary.totalVisits).toBe(4);
    expect(webCity.summary.completedVisits).toBe(4);
    expect(webCity.summary.totalDurationMs).toBe(202 * min);
    expect(webCity.summary.workPurposeDurationMs).toBe(150 * min);
    expect(webCity.summary.preliminaryDurationMs).toBe(52 * min);
    expect(webCity.summary.workCompletedOutcomes).toBe(1);
    expect(webCity.summary.partialWorkCompletedOutcomes).toBe(1);
    expect(webCity.summary.gpsVerifiedVisits).toBe(3);
    expect(webCity.summary.approvedExceptionVisits).toBe(1);
    expect(webCity.summary.averageVisitsPerResolvedIssue).toBe(4);
    expect(webCity.workCycleSummary.totalDistinctCycles).toBe(1);
    expect(webCity.workCycleSummary.complianceRate).toBe(100);

    // Parity check across Mobile TS and Web JS backends
    expect({
      ...webCity.summary,
      averageVisitsPerResolvedIssue:
        webCity.summary.averageVisitsPerResolvedIssue,
    }).toEqual(mobCity.summary);
    expect(webCity.workCycleSummary).toEqual(mobCity.workCycleSummary);
    expect(webCity.exceptionSummary).toEqual(mobCity.exceptionSummary);
    expect(webCity.departmentBreakdown).toEqual(mobCity.departmentBreakdown);

    // Privacy check: no raw GPS coordinates leaked
    const raw = JSON.stringify(webCity);
    expect(raw.includes("25.282")).toBe(false);
    expect(raw.includes("82.996")).toBe(false);
  });

  test("Authorization and CSV formula injection protection hold in Web backend", async () => {
    const db = new InMemoryConvexDb();
    seedBaseActors(db);
    const ctx = createCtx(db);

    await expect(
      webAnalytics.getCitySiteVisitAnalytics._handler(ctx, {
        cityAdminUserId: "user_citizen",
        period: "30d",
      }),
    ).rejects.toThrow(/Unauthorized/i);

    await expect(
      webAnalytics.getSiteVisitAnalyticsExportData._handler(ctx, {
        requesterUserId: "user_ca1",
        exportType: "city_summary",
      }),
    ).rejects.toThrow(/Unauthorized/i);

    db.seed("fieldOfficers", "fo_bad", {
      userId: "user_fo1",
      fullName: "+1+2@SUM(A1)",
      city: "Varanasi",
      department: "road",
      accountApproved: true,
    });
    db.seed("issues", "iss_1", {
      issueCode: "VS-1",
      category: "road",
      department: "road",
      city: "Varanasi",
      status: "in_progress",
      workCycle: 1,
    });
    db.seed("fieldVisits", "v_csv", {
      issueId: "iss_1",
      fieldOfficerId: "fo_bad",
      checkInTime: Date.now() - 3600000,
      checkOutTime: Date.now() - 1800000,
      duration: 1800000,
      initialVisitPurpose: "start_work",
      visitPurpose: "start_work",
      visitOutcome: "work_completed",
      status: "completed",
      verificationStatus: "verified",
      workCycle: 1,
    });

    const csvOut = await webAnalytics.getSiteVisitAnalyticsExportData._handler(
      ctx,
      {
        requesterUserId: "user_admin",
        exportType: "officer_summary",
      },
    );
    expect(csvOut.csvContent).toContain(`"'+1+2@SUM(A1)"`);
  });
});
