"use client";

import React, { useMemo, useState } from "react";
import { useConvex, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Activity,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  Database,
  Download,
  Filter,
  Globe,
  Layers,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
  Wrench,
} from "lucide-react";
import ResourceAnalyticsSection from "./ResourceAnalyticsSection";

const PERIOD_OPTIONS = [
  { key: "7d", label: "Last 7 Days" },
  { key: "30d", label: "Last 30 Days" },
  { key: "90d", label: "Last 90 Days" },
  { key: "all", label: "All Time" },
  { key: "custom", label: "Custom" },
];

const PURPOSE_FILTER_OPTIONS = [
  { key: "all", label: "All Purposes" },
  { key: "site_inspection", label: "Site Inspection" },
  { key: "resource_assessment", label: "Resource Assessment" },
  { key: "start_work", label: "Start Work" },
  { key: "continue_work", label: "Continue Work" },
  { key: "follow_up_inspection", label: "Follow-up Inspection" },
  { key: "rework", label: "Rework" },
  { key: "emergency_response", label: "Emergency Response" },
  { key: "other", label: "Other" },
  { key: "legacy_not_recorded", label: "Purpose Not Recorded" },
];

const OUTCOME_FILTER_OPTIONS = [
  { key: "all", label: "All Outcomes" },
  { key: "work_completed", label: "Work Completed" },
  { key: "partial_work_completed", label: "Partial Work Completed" },
  { key: "inspection_completed", label: "Inspection Completed" },
  { key: "assessment_completed", label: "Assessment Completed" },
  { key: "awaiting_materials", label: "Awaiting Materials" },
  { key: "manpower_required", label: "Manpower Required" },
  { key: "unable_to_proceed", label: "Unable to Proceed" },
  { key: "follow_up_required", label: "Follow-Up Required" },
  { key: "other", label: "Other" },
  { key: "outcome_not_recorded", label: "Outcome Not Recorded" },
];

const VERIFICATION_FILTER_OPTIONS = [
  { key: "all", label: "All Verification States" },
  { key: "gps_verified", label: "GPS Verified" },
  { key: "approved_exception", label: "Approved Exception" },
  { key: "pending_exception", label: "Pending Review" },
  { key: "rejected_exception", label: "Exception Rejected" },
  { key: "unknown", label: "Unknown / Legacy" },
];

const PURPOSE_BAR_COLORS = [
  "bg-sky-500",
  "bg-emerald-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-teal-500",
  "bg-pink-500",
  "bg-indigo-500",
  "bg-slate-500",
];

function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "N/A";
  if (ms === 0) return "0m";
  if (ms < 60000) return "< 1m";
  const mins = Math.floor(ms / 60000);
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${rem}m`;
}

function formatRate(rate) {
  return typeof rate === "number" && Number.isFinite(rate) ? `${rate}%` : "N/A";
}

function toInputDateValue(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function SiteVisitAnalyticsDashboard({ role, userId }) {
  const convex = useConvex();
  const isSystemAdmin = role === "admin";

  const [period, setPeriod] = useState("30d");
  const [customStartDate, setCustomStartDate] = useState(() =>
    toInputDateValue(Date.now() - 30 * 24 * 60 * 60 * 1000)
  );
  const [customEndDate, setCustomEndDate] = useState(() => toInputDateValue(Date.now()));
  const [selectedCity, setSelectedCity] = useState("all");
  const [selectedDepartment, setSelectedDepartment] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedOfficerId, setSelectedOfficerId] = useState("all");
  const [visitPurpose, setVisitPurpose] = useState("all");
  const [visitOutcome, setVisitOutcome] = useState("all");
  const [verificationStatus, setVerificationStatus] = useState("all");
  const [workCycleInput, setWorkCycleInput] = useState("");
  const [officerPage, setOfficerPage] = useState(1);
  const [cityPage, setCityPage] = useState(1);
  const [exportType, setExportType] = useState("department_summary");
  const [isExporting, setIsExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState(null);

  const tzOffset = useMemo(() => -new Date().getTimezoneOffset(), []);

  const customRangeBounds = useMemo(() => {
    if (period !== "custom") return { valid: true, startMs: undefined, endMs: undefined, error: null };
    const startMs = new Date(`${customStartDate}T00:00:00`).getTime();
    const endMs = new Date(`${customEndDate}T23:59:59.999`).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return { valid: false, startMs: undefined, endMs: undefined, error: "Select valid start and end dates." };
    }
    if (endMs < startMs) {
      return { valid: false, startMs, endMs, error: "End date must be on or after start date." };
    }
    if (endMs - startMs > 366 * 24 * 60 * 60 * 1000) {
      return { valid: false, startMs, endMs, error: "Custom date range cannot exceed 366 days." };
    }
    return { valid: true, startMs, endMs, error: null };
  }, [period, customStartDate, customEndDate]);

  const parsedWorkCycle = useMemo(() => {
    const trimmed = workCycleInput.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 1 ? n : undefined;
  }, [workCycleInput]);

  const planningAnalytics = useQuery(
    api.workPlans.getFieldOfficerPlanningAnalytics,
    userId
      ? {
          requesterUserId: userId,
          city: isSystemAdmin && selectedCity !== "all" ? selectedCity : undefined,
          period: period === "custom" ? "30d" : period,
          timezoneOffsetMinutes: tzOffset,
        }
      : "skip"
  );

  const checklistAnalytics = useQuery(
    api.siteVisitAnalytics.getChecklistAnalytics,
    userId
      ? {
          userId,
          city: isSystemAdmin && selectedCity !== "all" ? selectedCity : undefined,
          category: selectedCategory !== "all" ? selectedCategory : undefined,
          period: period === "custom" ? "30d" : period,
        }
      : "skip"
  );

  const cityAnalytics = useQuery(
    api.siteVisitAnalytics.getCitySiteVisitAnalytics,
    !isSystemAdmin && userId && customRangeBounds.valid
      ? {
          cityAdminUserId: userId,
          period,
          customStartMs: customRangeBounds.startMs,
          customEndMs: customRangeBounds.endMs,
          department: selectedDepartment === "all" ? undefined : selectedDepartment,
          category: selectedCategory === "all" ? undefined : selectedCategory,
          fieldOfficerId: selectedOfficerId === "all" ? undefined : selectedOfficerId,
          visitPurpose: visitPurpose === "all" ? undefined : visitPurpose,
          visitOutcome: visitOutcome === "all" ? undefined : visitOutcome,
          verificationStatus: verificationStatus === "all" ? undefined : verificationStatus,
          workCycle: parsedWorkCycle,
          officerPage,
          officerPageSize: 15,
          timezoneOffsetMinutes: tzOffset,
        }
      : "skip"
  );

  const systemAnalytics = useQuery(
    api.siteVisitAnalytics.getSystemSiteVisitAnalytics,
    isSystemAdmin && userId && customRangeBounds.valid
      ? {
          adminUserId: userId,
          period,
          customStartMs: customRangeBounds.startMs,
          customEndMs: customRangeBounds.endMs,
          city: selectedCity === "all" ? undefined : selectedCity,
          department: selectedDepartment === "all" ? undefined : selectedDepartment,
          category: selectedCategory === "all" ? undefined : selectedCategory,
          visitPurpose: visitPurpose === "all" ? undefined : visitPurpose,
          visitOutcome: visitOutcome === "all" ? undefined : visitOutcome,
          verificationStatus: verificationStatus === "all" ? undefined : verificationStatus,
          workCycle: parsedWorkCycle,
          cityPage,
          cityPageSize: 15,
          officerPage,
          officerPageSize: 15,
          timezoneOffsetMinutes: tzOffset,
        }
      : "skip"
  );

  const analytics = isSystemAdmin ? systemAnalytics : cityAnalytics;

  const handleResetFilters = () => {
    setPeriod("30d");
    setSelectedCity("all");
    setSelectedDepartment("all");
    setSelectedCategory("all");
    setSelectedOfficerId("all");
    setVisitPurpose("all");
    setVisitOutcome("all");
    setVerificationStatus("all");
    setWorkCycleInput("");
    setOfficerPage(1);
    setCityPage(1);
  };

  const handleExportCsv = async () => {
    if (!userId || !customRangeBounds.valid) return;
    setIsExporting(true);
    setExportFeedback(null);
    try {
      const result = await convex.query(api.siteVisitAnalytics.getSiteVisitAnalyticsExportData, {
        requesterUserId: userId,
        exportType,
        period,
        customStartMs: customRangeBounds.startMs,
        customEndMs: customRangeBounds.endMs,
        city: isSystemAdmin && selectedCity !== "all" ? selectedCity : undefined,
        department: selectedDepartment !== "all" ? selectedDepartment : undefined,
        category: selectedCategory !== "all" ? selectedCategory : undefined,
        fieldOfficerId: !isSystemAdmin && selectedOfficerId !== "all" ? selectedOfficerId : undefined,
        visitPurpose: visitPurpose !== "all" ? visitPurpose : undefined,
        visitOutcome: visitOutcome !== "all" ? visitOutcome : undefined,
        verificationStatus: verificationStatus !== "all" ? verificationStatus : undefined,
        workCycle: parsedWorkCycle,
        timezoneOffsetMinutes: tzOffset,
      });

      const blob = new Blob([result.csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", result.filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setExportFeedback(`Exported ${result.rowCount} rows to ${result.filename}`);
    } catch (err) {
      setExportFeedback(err?.message || "Failed to export site visit analytics CSV.");
    } finally {
      setIsExporting(false);
    }
  };

  const trendItems = useMemo(() => {
    const arr = analytics?.activityTrend ?? [];
    return arr.slice(-14);
  }, [analytics?.activityTrend]);

  const trendMax = useMemo(
    () =>
      Math.max(
        1,
        ...trendItems.map((t) =>
          Math.max(
            t.visitsStarted || 0,
            t.visitsCompleted || 0,
            t.exceptionRequests || 0,
            t.reworkVisits || 0
          )
        )
      ),
    [trendItems]
  );

  if (!customRangeBounds.valid) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Invalid Custom Date Range
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">{customRangeBounds.error}</p>
            </div>
          </div>
          <button
            onClick={handleResetFilters}
            className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
          >
            Reset Range
          </button>
        </div>
      </div>
    );
  }

  if (analytics === undefined) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (!analytics || !analytics.summary) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
        <h3 className="text-base font-black text-slate-900 dark:text-white">
          Site Visit Analytics Unavailable
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Ensure you are signed in with an authorized administrative role.
        </p>
      </div>
    );
  }

  const {
    scope = {},
    summary = {},
    purposeDistribution = {},
    outcomeDistribution = {},
    exceptionSummary = {},
    workCycleSummary = {},
    dataQuality = {},
    departmentBreakdown = [],
    cityBreakdown = [],
    cityPagination = { page: 1, totalPages: 1, total: 0 },
    officerBreakdown = [],
    officerPagination = { page: 1, totalPages: 1, total: 0 },
    availableFilters = {},
  } = analytics;

  const activePurposeItems = (purposeDistribution.items ?? []).filter(
    (item) => item.finalCount > 0 || item.initialCount > 0 || item.durationMs > 0
  );
  const activeOutcomeItems = (outcomeDistribution.items ?? []).filter((item) => item.count > 0);

  return (
    <div className="space-y-6">
      {/* Header + Export Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 text-[11px] font-bold uppercase tracking-wider">
                <Compass className="w-3.5 h-3.5" />
                {isSystemAdmin ? "Global Field Operations" : `${scope.city || "City"} Field Operations`}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Timezone: {analytics.period?.timezone}
              </span>
            </div>
            <h2 className="text-xl lg:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              Site Visit Analytics &amp; Operations Intelligence
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Deterministic aggregation across check-ins, purpose intervals, outcomes, arrival/departure exceptions, and work cycles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={exportType}
              onChange={(e) => setExportType(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="department_summary">Export: Department Summary</option>
              {isSystemAdmin && <option value="city_summary">Export: City Summary</option>}
              <option value="officer_summary">Export: Officer Activity Summary</option>
              <option value="purpose_distribution">Export: Purpose Distribution</option>
              <option value="exception_summary">Export: Exception Review Summary</option>
              <option value="work_cycle_summary">Export: Work Cycle Compliance</option>
            </select>

            <button
              onClick={handleExportCsv}
              disabled={isExporting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {isExporting ? "Exporting..." : "Export CSV"}
            </button>

            <button
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {exportFeedback && (
          <div className="mt-3 text-xs font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-xl px-3 py-2">
            {exportFeedback}
          </div>
        )}

        {/* Filters Row */}
        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Period
            </label>
            <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  onClick={() => {
                    setPeriod(opt.key);
                    setOfficerPage(1);
                    setCityPage(1);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    period === opt.key
                      ? "bg-teal-600 text-white"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {period === "custom" && (
            <>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
                />
              </div>
            </>
          )}

          {isSystemAdmin && (
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                City
              </label>
              <select
                value={selectedCity}
                onChange={(e) => {
                  setSelectedCity(e.target.value);
                  setCityPage(1);
                  setOfficerPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                <option value="all">All Cities</option>
                {(availableFilters.cities ?? []).map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Department
            </label>
            <select
              value={selectedDepartment}
              onChange={(e) => {
                setSelectedDepartment(e.target.value);
                setOfficerPage(1);
              }}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="all">All Departments</option>
              {(availableFilters.departments ?? []).map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Category
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setOfficerPage(1);
              }}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              {(availableFilters.categories ?? []).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {!isSystemAdmin && (
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Field Officer
              </label>
              <select
                value={selectedOfficerId}
                onChange={(e) => {
                  setSelectedOfficerId(e.target.value);
                  setOfficerPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                <option value="all">All City Officers</option>
                {(availableFilters.officers ?? []).map((off) => (
                  <option key={off.fieldOfficerId} value={off.fieldOfficerId}>
                    {off.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Purpose
            </label>
            <select
              value={visitPurpose}
              onChange={(e) => setVisitPurpose(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              {PURPOSE_FILTER_OPTIONS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Outcome
            </label>
            <select
              value={visitOutcome}
              onChange={(e) => setVisitOutcome(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              {OUTCOME_FILTER_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Verification
            </label>
            <select
              value={verificationStatus}
              onChange={(e) => setVerificationStatus(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              {VERIFICATION_FILTER_OPTIONS.map((v) => (
                <option key={v.key} value={v.key}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="w-28">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Work Cycle #
            </label>
            <input
              type="number"
              min="1"
              placeholder="All"
              value={workCycleInput}
              onChange={(e) => setWorkCycleInput(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Visits Started
          </div>
          <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
            {summary.totalVisits ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Completed: {summary.completedVisits ?? 0} · Active: {summary.activeVisits ?? 0} · Cancelled:{" "}
            {summary.cancelledVisits ?? 0}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Issues &amp; Officers
          </div>
          <div className="mt-1 text-2xl font-black text-sky-600 dark:text-sky-400">
            {summary.distinctIssues ?? 0} issues
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Active officers: {summary.activeOfficersCount ?? 0} · Multi-visit issues:{" "}
            {summary.issuesWithMultipleVisits ?? 0}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Site Duration
          </div>
          <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
            {formatDuration(summary.totalDurationMs)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Avg: {formatDuration(summary.averageDurationMs)} · Median:{" "}
            {formatDuration(summary.medianDurationMs)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Work-Purpose Duration
          </div>
          <div className="mt-1 text-2xl font-black text-teal-600 dark:text-teal-400">
            {formatDuration(summary.workPurposeDurationMs)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Preliminary (Inspection/Assessment): {formatDuration(summary.preliminaryDurationMs)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            GPS Verification Rate
          </div>
          <div className="mt-1 text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {formatRate(summary.gpsVerificationRate)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            GPS verified: {summary.gpsVerifiedVisits ?? 0} / {summary.knownVerificationDenominator ?? 0} known
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Location Compliance
          </div>
          <div className="mt-1 text-2xl font-black text-blue-600 dark:text-blue-400">
            {formatRate(summary.locationComplianceRate)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Includes {summary.approvedExceptionVisits ?? 0} approved exceptions (
            {formatRate(summary.approvedExceptionRate)})
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pending Exception Reviews
          </div>
          <div className="mt-1 text-2xl font-black text-amber-600 dark:text-amber-400">
            {exceptionSummary.pendingReviewsTotal ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Arrival: {exceptionSummary.pendingArrivalReviews ?? 0} · Departure:{" "}
            {exceptionSummary.pendingDepartureReviews ?? 0}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Work Cycle Compliance
          </div>
          <div className="mt-1 text-2xl font-black text-violet-600 dark:text-violet-400">
            {formatRate(workCycleSummary.complianceRate)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Avg visits/resolved issue:{" "}
            {summary.averageVisitsPerResolvedIssue !== null &&
            summary.averageVisitsPerResolvedIssue !== undefined
              ? summary.averageVisitsPerResolvedIssue
              : "N/A"}{" "}
            · Rework cycles: {workCycleSummary.reworkCycles ?? 0}
          </div>
        </div>
      </div>

      {/* Trends & Purpose Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-sky-500" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Operational Activity Trend
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">Latest {trendItems.length} active days</span>
          </div>

          {trendItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No visit activity recorded in this reporting window.
            </div>
          ) : (
            <div className="space-y-3">
              {trendItems.map((day) => (
                <div key={day.date} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-200">{day.label}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Started {day.visitsStarted} · Completed {day.visitsCompleted} · Work Out{" "}
                      {day.workCompletedOutcomes} · Exc {day.exceptionRequests} · Rework{" "}
                      {day.reworkVisits}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 h-2">
                    <div className="bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-500 rounded-full"
                        style={{
                          width: `${Math.max(day.visitsStarted > 0 ? 8 : 0, Math.round((day.visitsStarted / trendMax) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{
                          width: `${Math.max(day.visitsCompleted > 0 ? 8 : 0, Math.round((day.visitsCompleted / trendMax) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-500 rounded-full"
                        style={{
                          width: `${Math.max(day.exceptionRequests > 0 ? 8 : 0, Math.round((day.exceptionRequests / trendMax) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-orange-500 rounded-full"
                        style={{
                          width: `${Math.max(day.reworkVisits > 0 ? 8 : 0, Math.round((day.reworkVisits / trendMax) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> Visits Started
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Completed Visits
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Exception Requests
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-500" /> Rework Visits
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-violet-500" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Visit Purpose Distribution (Final Purpose)
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              {purposeDistribution.visitsWithPurposeChange ?? 0} visits changed purpose
            </span>
          </div>

          {activePurposeItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No purpose data recorded for this period.
            </div>
          ) : (
            <div className="space-y-3">
              {activePurposeItems.map((item, idx) => (
                <div key={item.purpose} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {item.label}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Final: {item.finalCount} (Initial: {item.initialCount}) ·{" "}
                      {formatRate(item.percentage)} · {formatDuration(item.durationMs)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${PURPOSE_BAR_COLORS[idx % PURPOSE_BAR_COLORS.length]}`}
                      style={{ width: `${Math.max(item.finalCount > 0 ? 3 : 0, item.percentage ?? 0)}%` }}
                    />
                  </div>
                </div>
              ))}

              {(purposeDistribution.commonTransitions ?? []).length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Common Mid-Visit Purpose Transitions
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {purposeDistribution.commonTransitions.map((t) => (
                      <span
                        key={t.label}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        {t.label} ({t.count})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Outcomes + Exception & Work Cycle Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Visit Outcomes
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-4">
            Reported check-out outcomes (cancelled excluded: {summary.cancelledVisits ?? 0}). Distinct from approved issue resolution.
          </p>
          {activeOutcomeItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">No completed outcomes recorded.</div>
          ) : (
            <div className="space-y-2.5">
              {activeOutcomeItems.map((o) => (
                <div key={o.outcome} className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{o.label}</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {o.count} ({formatRate(o.percentage)})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <MapPin className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Arrival vs Departure Exceptions
            </h3>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Exception Request Rate</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatRate(exceptionSummary.exceptionRequestRate)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Arrival (Req / App / Pen / Rej)</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {exceptionSummary.arrivalExceptionRequests ?? 0} /{" "}
                {exceptionSummary.approvedArrivalExceptions ?? 0} /{" "}
                {exceptionSummary.pendingArrivalReviews ?? 0} /{" "}
                {exceptionSummary.rejectedArrivalReviews ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Departure (Req / App / Pen / Rej)</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {exceptionSummary.departureExceptionRequests ?? 0} /{" "}
                {exceptionSummary.approvedDepartureExceptions ?? 0} /{" "}
                {exceptionSummary.pendingDepartureReviews ?? 0} /{" "}
                {exceptionSummary.rejectedDepartureReviews ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Avg Review Response</span>
              <span className="font-bold text-sky-600 dark:text-sky-400">
                {formatDuration(exceptionSummary.averageReviewResponseMs)} (Med:{" "}
                {formatDuration(exceptionSummary.medianReviewResponseMs)})
              </span>
            </div>
            {(exceptionSummary.topReasons ?? []).length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Common Exception Categories
                </div>
                {exceptionSummary.topReasons.map((r) => (
                  <div key={r.reason} className="flex justify-between text-[11px]">
                    <span className="text-slate-700 dark:text-slate-300">{r.reason}</span>
                    <span className="font-bold text-slate-900 dark:text-white">{r.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-teal-500" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Work Cycle Compliance
            </h3>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Distinct Cycles Tracked</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {workCycleSummary.totalDistinctCycles ?? 0} ({workCycleSummary.evaluableCycles ?? 0} evaluable)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">With Eligible Work Visit</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {workCycleSummary.cyclesWithEligibleWorkVisit ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Ready for Submission</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {workCycleSummary.cyclesReadyForSubmission ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Awaiting Check-Out / Review</span>
              <span className="font-bold text-amber-600 dark:text-amber-400">
                {workCycleSummary.cyclesAwaitingCheckout ?? 0} /{" "}
                {workCycleSummary.cyclesAwaitingLocationReview ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Preliminary Only / Further Work</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {workCycleSummary.cyclesPreliminaryOnly ?? 0} /{" "}
                {workCycleSummary.cyclesRequiringFurtherWork ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Rejected Exc / Unknown Legacy</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {workCycleSummary.cyclesExceptionRejected ?? 0} /{" "}
                {workCycleSummary.cyclesUnknownLegacy ?? 0}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Department-Wise Breakdown Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-500" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Department-Wise Site Visit Comparison
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click a department row to filter
          </span>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-bold">Department</th>
                <th className="px-4 py-3 font-bold">Total Visits</th>
                <th className="px-4 py-3 font-bold">Completed</th>
                <th className="px-4 py-3 font-bold">Work Completed Out.</th>
                <th className="px-4 py-3 font-bold">Avg Duration</th>
                <th className="px-4 py-3 font-bold">GPS Rate</th>
                <th className="px-4 py-3 font-bold">Pending Exc</th>
                <th className="px-4 py-3 font-bold">Cycle Compliance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {departmentBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No department visit data for current filters.
                  </td>
                </tr>
              ) : (
                departmentBreakdown.map((dept) => (
                  <tr
                    key={dept.department}
                    onClick={() => {
                      setSelectedDepartment(
                        selectedDepartment === dept.department ? "all" : dept.department
                      );
                      setOfficerPage(1);
                    }}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {dept.label}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {dept.totalVisits}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {dept.completedVisits}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {dept.workCompletedOutcomes}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {formatDuration(dept.averageDurationMs)}
                    </td>
                    <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                      {formatRate(dept.gpsVerificationRate)}
                    </td>
                    <td className="px-4 py-3 font-bold text-amber-600 dark:text-amber-400">
                      {dept.pendingExceptions}
                    </td>
                    <td className="px-4 py-3 font-bold text-violet-600 dark:text-violet-400">
                      {formatRate(dept.workCycleComplianceRate)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* System Admin Cross-City Comparison Table */}
      {isSystemAdmin && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-sky-500" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Cross-City Comparison
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>
                Page {cityPagination.page} of {cityPagination.totalPages} ({cityPagination.total} cities)
              </span>
              <button
                disabled={cityPagination.page <= 1}
                onClick={() => setCityPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                disabled={cityPagination.page >= cityPagination.totalPages}
                onClick={() => setCityPage((p) => p + 1)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-bold">City</th>
                  <th className="px-4 py-3 font-bold">Total Visits</th>
                  <th className="px-4 py-3 font-bold">Completed</th>
                  <th className="px-4 py-3 font-bold">Active Officers</th>
                  <th className="px-4 py-3 font-bold">GPS Verification Rate</th>
                  <th className="px-4 py-3 font-bold">Location Compliance</th>
                  <th className="px-4 py-3 font-bold">Pending Exceptions</th>
                  <th className="px-4 py-3 font-bold">Work Cycle Compliance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cityBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      No city visit data available for selected filters.
                    </td>
                  </tr>
                ) : (
                  cityBreakdown.map((c) => (
                    <tr
                      key={c.city}
                      onClick={() => {
                        setSelectedCity(selectedCity === c.city ? "all" : c.city);
                        setOfficerPage(1);
                      }}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{c.city}</td>
                      <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                        {c.totalVisits}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                        {c.completedVisits}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                        {c.activeOfficersCount}
                      </td>
                      <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                        {formatRate(c.gpsVerificationRate)}
                      </td>
                      <td className="px-4 py-3 font-bold text-blue-600 dark:text-blue-400">
                        {formatRate(c.locationComplianceRate)}
                      </td>
                      <td className="px-4 py-3 font-bold text-amber-600 dark:text-amber-400">
                        {c.pendingExceptions}
                      </td>
                      <td className="px-4 py-3 font-bold text-violet-600 dark:text-violet-400">
                        {formatRate(c.workCycleComplianceRate)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Field Officer Activity Breakdown Table (Paginated, privacy-safe aggregate metrics only) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-500" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Officer Site Visit Activity
            </h3>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>
              Page {officerPagination.page} of {officerPagination.totalPages} ({officerPagination.total} officers)
            </span>
            <button
              disabled={officerPagination.page <= 1}
              onClick={() => setOfficerPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              disabled={officerPagination.page >= officerPagination.totalPages}
              onClick={() => setOfficerPage((p) => p + 1)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-bold">Field Officer</th>
                <th className="px-4 py-3 font-bold">Department</th>
                {isSystemAdmin && <th className="px-4 py-3 font-bold">City</th>}
                <th className="px-4 py-3 font-bold">Total Visits</th>
                <th className="px-4 py-3 font-bold">Completed Work</th>
                <th className="px-4 py-3 font-bold">Total Site Time</th>
                <th className="px-4 py-3 font-bold">Work-Purpose Time</th>
                <th className="px-4 py-3 font-bold">GPS Rate</th>
                <th className="px-4 py-3 font-bold">Approved Exc</th>
                <th className="px-4 py-3 font-bold">Pending</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {officerBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={isSystemAdmin ? 10 : 9} className="px-4 py-8 text-center text-slate-500">
                    No officer visit activity matching current filters.
                  </td>
                </tr>
              ) : (
                officerBreakdown.map((off) => (
                  <tr
                    key={off.fieldOfficerId}
                    onClick={() => {
                      if (!isSystemAdmin) {
                        setSelectedOfficerId(
                          selectedOfficerId === off.fieldOfficerId ? "all" : off.fieldOfficerId
                        );
                      }
                    }}
                    className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                      !isSystemAdmin ? "cursor-pointer" : ""
                    }`}
                  >
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {off.fullName}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {off.departmentLabel}
                    </td>
                    {isSystemAdmin && (
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{off.city}</td>
                    )}
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {off.totalVisits}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {off.completedWorkVisits}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {formatDuration(off.totalDurationMs)}
                    </td>
                    <td className="px-4 py-3 font-bold text-teal-600 dark:text-teal-400">
                      {formatDuration(off.workPurposeDurationMs)}
                    </td>
                    <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                      {formatRate(off.gpsVerificationRate)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-blue-600 dark:text-blue-400">
                      {off.approvedExceptionVisits}
                    </td>
                    <td className="px-4 py-3 font-bold text-amber-600 dark:text-amber-400">
                      {off.pendingExceptionsCount}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* V2.3 Work Checklist QA Compliance Panel */}
      {checklistAnalytics && (
        <div className="rounded-2xl border border-teal-200/80 dark:border-teal-900/50 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                Work Checklist &amp; Resolution QA Intelligence
              </h3>
            </div>
            <span className="text-xs font-bold text-teal-600 dark:text-teal-400">
              {checklistAnalytics.summary?.totalChecklists ?? 0} Checklists Tracked
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">AI Adoption</div>
              <div className="text-base font-black text-violet-600 dark:text-violet-400 mt-0.5">
                {formatRate(checklistAnalytics.summary?.aiAdoptionRate)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Mandatory Done</div>
              <div className="text-base font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatRate(checklistAnalytics.summary?.mandatoryCompletionRate)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Verified</div>
              <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                {checklistAnalytics.summary?.verifiedCount ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Blocked Items</div>
              <div className="text-base font-black text-red-600 dark:text-red-400 mt-0.5">
                {checklistAnalytics.summary?.blockedTasksCount ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">N/A Approved</div>
              <div className="text-base font-black text-amber-600 dark:text-amber-400 mt-0.5">
                {checklistAnalytics.summary?.naApprovedCount ?? 0}/
                {checklistAnalytics.summary?.naRequestedCount ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Amendments</div>
              <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                {checklistAnalytics.summary?.postApprovalAmendmentCount ?? 0}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-900/50">
              <div className="text-slate-500 dark:text-slate-400">Photo Evidence QA</div>
              <div className="text-base font-black text-teal-600 dark:text-teal-400 mt-0.5">
                {formatRate(checklistAnalytics.summary?.evidenceComplianceRate)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Missing Mandatory Photo</div>
              <div className="text-base font-black text-amber-600 dark:text-amber-400 mt-0.5">
                {checklistAnalytics.summary?.missingMandatoryPhotoItems ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Avg Photos / Checklist</div>
              <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                {checklistAnalytics.summary?.avgPhotosPerChecklist ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">New vs Reused Photos</div>
              <div className="text-base font-black text-blue-600 dark:text-blue-400 mt-0.5">
                {checklistAnalytics.summary?.newUploadsCount ?? 0} /{" "}
                {checklistAnalytics.summary?.reusedEvidenceCount ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Evidence Rework</div>
              <div className="text-base font-black text-rose-600 dark:text-rose-400 mt-0.5">
                {checklistAnalytics.summary?.evidenceRelatedReworkCount ?? 0}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* V2.4 Smart Field Task Planning & Operational Efficiency Panel */}
      {planningAnalytics && (
        <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-5 shadow-sm mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 text-xs font-black">
                V2.4
              </span>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  Field Task Planning &amp; Operational Efficiency
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Daily work plan adoption, estimated route distance, capacity &amp; SLA-risk workload
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              {planningAnalytics.summary?.planCount ?? 0} Plans Tracked
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs mb-3">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Plan Adoption</div>
              <div className="text-base font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatRate(planningAnalytics.summary?.planAdoptionRate)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Task Completion</div>
              <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                {formatRate(planningAnalytics.summary?.planCompletionRate)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Priority Adherence</div>
              <div className="text-base font-black text-teal-600 dark:text-teal-400 mt-0.5">
                {formatRate(planningAnalytics.summary?.priorityAdherenceRate)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Avg Est. Travel</div>
              <div className="text-base font-black text-blue-600 dark:text-blue-400 mt-0.5">
                {((planningAnalytics.summary?.avgEstimatedTravelMeters ?? 0) / 1000).toFixed(1)} km
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Deferred Tasks</div>
              <div className="text-base font-black text-amber-600 dark:text-amber-400 mt-0.5">
                {planningAnalytics.summary?.totalDeferredTasks ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">SLA-Risk Tasks</div>
              <div className="text-base font-black text-rose-600 dark:text-rose-400 mt-0.5">
                {planningAnalytics.summary?.totalSlaRiskTasks ?? 0}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Completed planned field tasks ({planningAnalytics.summary?.totalCompletedPlannedTasks ?? 0} /{" "}
            {planningAnalytics.summary?.totalPlannedTasks ?? 0}) are tracked separately from official Unit Officer resolutions (
            {planningAnalytics.summary?.totalOfficiallyResolvedFromPlans ?? 0}).{" "}
            {planningAnalytics.disclaimer}
          </p>
        </div>
      )}

      {/* V2.5 Municipal Resource & Inventory Analytics */}
      {userId && (
        <div className="mb-6">
          <ResourceAnalyticsSection userId={userId} role={role} />
        </div>
      )}

      {/* Data Quality & Historical Limitations Panel */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-5">
        <div className="flex items-center gap-2 mb-3">
          <Database className="w-4 h-4 text-slate-500" />
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Data Quality &amp; Historical Record Completeness
          </h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Legacy Visits</div>
            <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {dataQuality.legacyVisitsCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Missing Purpose</div>
            <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {dataQuality.missingPurposeCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Missing Outcome</div>
            <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {dataQuality.missingOutcomeCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Unknown Verif.</div>
            <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {dataQuality.unknownVerificationCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Invalid Duration</div>
            <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {dataQuality.invalidDurationCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Missing Hist. Class</div>
            <div className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {dataQuality.missingHistoricalClassificationCount ?? 0}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
