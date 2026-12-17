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

const routeOpt = loadConvexModule(
  path.join(__dirname, "../convex/lib/routeOptimization.js")
);
const planningUtils = loadConvexModule(
  path.join(__dirname, "../convex/lib/taskPlanningUtils.js")
);
const durationEst = loadConvexModule(
  path.join(__dirname, "../convex/lib/workDurationEstimator.js")
);
const priorityConfig = loadConvexModule(
  path.join(__dirname, "../convex/lib/taskPriorityConfig.js")
);
const workPlans = loadConvexModule(
  path.join(__dirname, "../convex/workPlans.js")
);

describe("CityCare Web Convex V2.4 Work Plans Sync", () => {
  const origin = { latitude: 25.3176, longitude: 82.9739 };
  const nowMs = Date.UTC(2026, 11, 15, 4, 0, 0);

  test("priority guardrails protect critical & SLA-breached stops in synced JS engine", () => {
    const res = routeOpt.optimizeFieldWorkRoute({
      candidates: [
        {
          issueId: "low_1",
          issueCode: "EL-L1",
          title: "Low nearby",
          category: "road",
          status: "assigned",
          priority: "low",
          slaDeadline: nowMs + 72 * 3600000,
          createdAt: nowMs - 86400000,
          latitude: 25.3178,
          longitude: 82.974,
        },
        {
          issueId: "crit_1",
          issueCode: "EL-C1",
          title: "Critical far",
          category: "road",
          status: "assigned",
          priority: "critical",
          slaDeadline: nowMs + 2 * 3600000,
          createdAt: nowMs - 86400000,
          latitude: 25.375,
          longitude: 83.02,
        },
      ],
      mode: "distance_efficient",
      origin,
      nowMs,
    });
    expect(res.stops[0].scored.candidate.issueId).toBe("crit_1");
    expect(res.stops[1].scored.candidate.issueId).toBe("low_1");
  });

  test("operational date uses Asia/Kolkata timezone and duration estimator works cleanly", () => {
    const lateUtc = Date.UTC(2026, 11, 15, 20, 0, 0);
    const ist = planningUtils.getOperationalPlanningDate(lateUtc, 330);
    expect(ist.planningDate).toBe("2026-12-16");
    expect(ist.timezone).toBe("Asia/Kolkata");

    const est = durationEst.estimateIssueWorkDuration({
      category: "water",
      priority: "high",
      status: "assigned",
      checklistTotalCount: 4,
      checklistCompletedCount: 1,
    });
    expect(est.estimatedWorkMinutes).toBe(
      est.estimatedInspectionMinutes + est.estimatedRepairMinutes
    );
  });

  test("synced convex workPlans exports all expected queries and mutations", () => {
    expect(workPlans.getFieldOfficerPlanningCandidates).toBeDefined();
    expect(workPlans.getFieldOfficerDailyPlan).toBeDefined();
    expect(workPlans.generateFieldOfficerDailyPlan).toBeDefined();
    expect(workPlans.saveFieldOfficerDailyPlan).toBeDefined();
    expect(workPlans.refreshFieldOfficerDailyPlan).toBeDefined();
    expect(workPlans.updatePlannedTaskOrder).toBeDefined();
    expect(workPlans.deferPlannedTask).toBeDefined();
    expect(workPlans.getUnitOfficerFieldPlans).toBeDefined();
    expect(workPlans.getFieldOfficerPlanningAnalytics).toBeDefined();
    expect(workPlans.addUnitOfficerPlanGuidance).toBeDefined();
  });

  test("V2.4.1 synced formatting labels and deviation helpers match mobile parity", () => {
    expect(priorityConfig.PLANNING_MODES.priority_first.shortLabel).toBe("Priority First");
    expect(priorityConfig.PLANNING_MODES.distance_efficient.shortLabel).toBe("Distance Efficient");
    expect(planningUtils.formatCategoryLabel("electricity")).toBe("Electricity");
    expect(planningUtils.getPlanActionDisplayMeta("move_up").label).toBe("Task Moved Up");
    expect(
      planningUtils.hasMeaningfulPlanDeviation([
        { bucket: "upcoming", sequenceOrder: 1, recommendedSequenceOrder: 1 },
      ])
    ).toBe(false);
    expect(
      planningUtils.hasMeaningfulPlanDeviation([
        { bucket: "upcoming", sequenceOrder: 2, recommendedSequenceOrder: 1 },
      ])
    ).toBe(true);
  });

  test("V2.4.1 synced workPlans prevents no-op revisions, locks active visit #1, and reports prior-day visits to UO", async () => {
    let seq = 1;
    const now = Date.now();
    const twoDaysAgo = now - 36 * 3600000;
    const store = {
      users: [
        { _id: "u_fo1", fullName: "Ravi Kumar", role: "field_officer", email: "ravi@cc.in" },
        { _id: "u_uo1", fullName: "Anita Sharma", role: "unit_officer", email: "anita@cc.in" },
      ],
      unitOfficers: [
        {
          _id: "uo_1",
          userId: "u_uo1",
          fullName: "Anita Sharma",
          city: "Varanasi",
          department: "road",
          accountApproved: true,
          assignedFieldOfficers: ["fo_1"],
        },
      ],
      fieldOfficers: [
        {
          _id: "fo_1",
          userId: "u_fo1",
          fullName: "Ravi Kumar",
          city: "Varanasi",
          department: "road",
          reportingUnitOfficerId: "uo_1",
          accountApproved: true,
          rating: 4.8,
        },
      ],
      issues: [
        {
          _id: "iss_act",
          issueCode: "EL-ACT",
          title: "Active junction work",
          category: "road",
          status: "in_progress",
          priority: "high",
          latitude: "25.321",
          longitude: "82.976",
          city: "Varanasi",
          assignedFieldOfficer: "u_fo1",
          slaDeadline: now + 6 * 3600000,
          createdAt: twoDaysAgo,
        },
        {
          _id: "iss_nxt",
          issueCode: "EL-NXT",
          title: "Curb repair",
          category: "road",
          status: "assigned",
          priority: "low",
          latitude: "25.331",
          longitude: "82.986",
          city: "Varanasi",
          assignedFieldOfficer: "u_fo1",
          slaDeadline: now + 48 * 3600000,
          createdAt: now - 3600000,
        },
      ],
      fieldVisits: [
        {
          _id: "fv_prior",
          issueId: "iss_act",
          fieldOfficerId: "fo_1",
          fieldOfficerUserId: "u_fo1",
          status: "active",
          visitPurpose: "start_work",
          checkInTime: twoDaysAgo,
          isExceptionVisit: true,
          verificationStatus: "verified",
          checkInExceptionReview: {
            status: "approved",
            reason: "Weak GPS signal",
          },
        },
      ],
      fieldOfficerWorkPlans: [],
      auditLogs: [],
      workChecklists: [],
      notifications: [],
    };

    const getTable = (t) => (store[t] = store[t] || []);
    const makeQuery = (t) => {
      const filters = [];
      const exec = () => getTable(t).filter((d) => filters.every((f) => f(d)));
      const chain = {
        withIndex: (_n, fn) => {
          const q = {
            eq: (f, v) => {
              filters.push((d) => d[f] === v);
              return q;
            },
            gte: (f, v) => {
              filters.push((d) => typeof d[f] === "number" && d[f] >= v);
              return q;
            },
          };
          fn(q);
          return chain;
        },
        order: (dir) => ({
          take: async (n) => {
            const rows = [...exec()];
            if (dir === "desc") rows.reverse();
            return rows.slice(0, n);
          },
          collect: async () => {
            const rows = [...exec()];
            if (dir === "desc") rows.reverse();
            return rows;
          },
        }),
        collect: async () => exec(),
        unique: async () => exec()[0] ?? null,
      };
      return chain;
    };
    const ctx = {
      auth: { getUserIdentity: async () => null },
      db: {
        query: (t) => makeQuery(t),
        get: async (id) => {
          for (const rows of Object.values(store)) {
            const found = rows.find((r) => r._id === id);
            if (found) return found;
          }
          return null;
        },
        insert: async (t, doc) => {
          const id = `${t}_${seq++}`;
          getTable(t).push({ _id: id, _creationTime: now, ...doc });
          return id;
        },
        patch: async (id, p) => {
          for (const rows of Object.values(store)) {
            const idx = rows.findIndex((r) => r._id === id);
            if (idx !== -1) {
              rows[idx] = { ...rows[idx], ...p };
              return;
            }
          }
        },
      },
    };

    const gen = await workPlans.generateFieldOfficerDailyPlan._handler(ctx, {
      userId: "u_fo1",
      mode: "balanced",
      timezoneOffsetMinutes: 330,
    });
    const noopMove = await workPlans.updatePlannedTaskOrder._handler(ctx, {
      userId: "u_fo1",
      planId: gen.planId,
      issueId: "iss_nxt",
      action: "move_up",
      expectedRevision: 1,
    });
    expect(noopMove.changed).toBe(false);
    expect(noopMove.reasonCode).toBe("ACTIVE_VISIT_LOCKED");
    expect(noopMove.revision).toBe(1);
    expect(store.fieldOfficerWorkPlans[0].manualAdjustments).toBeUndefined();

    const uoPlans = await workPlans.getUnitOfficerFieldPlans._handler(ctx, {
      userId: "u_uo1",
      timezoneOffsetMinutes: 330,
    });
    expect(uoPlans.officers[0].activeVisitsCount).toBe(1);
    expect(uoPlans.officers[0].visibleVisitsCount).toBe(1);
    expect(uoPlans.officers[0].recordedVisitsToday[0].startedPriorDay).toBe(true);
    expect(uoPlans.officers[0].recordedVisitsToday[0].effectiveVerificationLabel).toBe(
      "Check-In Exception Approved"
    );
  });
});
