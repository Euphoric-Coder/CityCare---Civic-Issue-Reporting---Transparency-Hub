"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  AlertTriangle,
  BarChart3,
  Box,
  Building2,
  CheckCircle2,
  Clock,
  Info,
  PackageCheck,
  TrendingUp,
} from "lucide-react";

const PERIODS = [
  { key: "7d", label: "7 Days" },
  { key: "30d", label: "30 Days" },
  { key: "90d", label: "90 Days" },
  { key: "all", label: "All Time" },
];

export default function ResourceAnalyticsSection({
  userId,
  role = "city_admin",
  defaultCity = null,
}) {
  const [period, setPeriod] = useState("30d");
  const [cityFilter, setCityFilter] = useState(defaultCity || "");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const analytics = useQuery(
    api.resources.getResourceAnalytics,
    userId
      ? {
          requesterUserId: userId,
          period,
          city: role === "admin" && cityFilter ? cityFilter : undefined,
          department: departmentFilter || undefined,
          category: categoryFilter || undefined,
        }
      : "skip"
  );

  const cityOptions = useMemo(() => {
    const list = analytics?.byCityUtilization ?? [];
    return list.map((c) => c.city).filter(Boolean);
  }, [analytics?.byCityUtilization]);

  if (!userId) return null;

  if (analytics === undefined) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 animate-pulse">
        <div className="h-5 w-64 bg-slate-200 dark:bg-slate-800 rounded mb-4" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-20 bg-slate-100 dark:bg-slate-800/60 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const s = analytics.summary ?? {};

  return (
    <div className="rounded-2xl border border-teal-200/80 dark:border-teal-900/60 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-5">
      {/* Header + Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center text-white shadow">
            <Box className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              V2.5 Municipal Resource &amp; Inventory Intelligence
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {role === "admin"
                ? "Cross-city resource utilization, approval velocity, material consumption & shortage SLA risks"
                : `City resource utilization, request fulfillment & shortage impact (${analytics.city ?? defaultCity ?? "City"})`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  period === p.key
                    ? "bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {role === "admin" && (
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <option value="">All Cities</option>
              {cityOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="">All Departments</option>
            <option value="electricity">Electricity</option>
            <option value="road">Road</option>
            <option value="water">Water</option>
            <option value="drainage">Drainage</option>
            <option value="sanitation">Sanitation</option>
            <option value="solid_waste">Solid Waste</option>
            <option value="public_health">Public Health</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="">All Resource Categories</option>
            <option value="electrical">Electrical</option>
            <option value="road_civil">Road &amp; Civil</option>
            <option value="plumbing_water">Water &amp; Plumbing</option>
            <option value="drainage_sewer">Drainage</option>
            <option value="sanitation_cleaning">Sanitation</option>
            <option value="safety_gear">Safety Gear</option>
            <option value="heavy_machinery">Machinery</option>
            <option value="skilled_labour">Manpower</option>
            <option value="transport_vehicle">Vehicles</option>
          </select>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Total Requests
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">
            {s.totalRequestsCount ?? 0}
          </div>
          <div className="text-[10.5px] text-slate-500">
            {s.outstandingRequestsCount ?? 0} active/outstanding
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Approval &amp; Partial Rate
          </div>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
            {s.approvalRate !== null && s.approvalRate !== undefined ? `${s.approvalRate}%` : "—"}
          </div>
          <div className="text-[10.5px] text-slate-500">
            {s.partialApprovalRate !== null && s.partialApprovalRate !== undefined
              ? `${s.partialApprovalRate}% partial (${s.partiallyApprovedRequestsCount ?? 0})`
              : `Avg ${s.avgApprovalTimeMinutes !== null ? `${s.avgApprovalTimeMinutes}m` : "—"}`}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Fulfillment Rate
          </div>
          <div className="text-xl font-black text-cyan-600 dark:text-cyan-400 mt-0.5">
            {s.fulfillmentRate !== null && s.fulfillmentRate !== undefined
              ? `${s.fulfillmentRate}%`
              : "—"}
          </div>
          <div className="text-[10.5px] text-slate-500">
            Avg {s.avgFulfillmentTimeMinutes !== null ? `${s.avgFulfillmentTimeMinutes}m` : "—"} fulfill
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Shortage Escalations
          </div>
          <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5">
            {s.openShortageEscalationsCount ?? 0}{" "}
            <span className="text-xs font-bold text-slate-500">/ {s.shortageEscalationsCount ?? 0}</span>
          </div>
          <div className="text-[10.5px] text-slate-500">
            {s.criticalShortagesCount ?? 0} critical · Avg{" "}
            {s.avgShortageResolutionMinutes !== null && s.avgShortageResolutionMinutes !== undefined
              ? `${s.avgShortageResolutionMinutes}m`
              : "—"}{" "}
            res
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Shortage-Blocked &amp; SLA
          </div>
          <div className="text-xl font-black text-orange-600 dark:text-orange-400 mt-0.5">
            {s.blockedIssuesDueToShortagesCount ?? 0}
          </div>
          <div className="text-[10.5px] text-slate-500">
            {s.resourceRelatedSlaRiskCount ?? 0} resource SLA risks
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Equipment Utilization
          </div>
          <div className="text-xl font-black text-violet-600 dark:text-violet-400 mt-0.5">
            {s.equipmentUtilizationRate !== null && s.equipmentUtilizationRate !== undefined
              ? `${s.equipmentUtilizationRate}%`
              : "—"}
          </div>
          <div className="text-[10.5px] text-slate-500">
            {s.damageAndLossEvents ?? 0} damaged/lost events
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Outstanding Returns
          </div>
          <div className="text-xl font-black text-rose-600 dark:text-rose-400 mt-0.5">
            {s.outstandingReturnsCount ?? 0}
          </div>
          <div className="text-[10.5px] text-slate-500">
            {s.unusedMaterialReturnEvents ?? 0} unused material returns
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            External Allocations
          </div>
          <div className="text-xl font-black text-indigo-600 dark:text-indigo-400 mt-0.5">
            {s.externalAllocationsCount ?? 0}
          </div>
          <div className="text-[10.5px] text-slate-500">
            Separate from warehouse stock
          </div>
        </div>
      </div>

      {/* Most Consumed / Requested Materials (Unit-Safe Table) */}
      <div>
        <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
          Resource Quantities by Individual Unit (Requested vs Approved vs Issued vs Consumed)
        </h4>
        {(analytics.mostConsumedMaterials ?? []).length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
            No submitted resource requests or consumption records in this period.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                <tr>
                  <th className="px-3 py-2.5">Resource</th>
                  <th className="px-3 py-2.5">Unit</th>
                  <th className="px-3 py-2.5">Requested</th>
                  <th className="px-3 py-2.5">Approved</th>
                  <th className="px-3 py-2.5">Issued</th>
                  <th className="px-3 py-2.5">Consumed</th>
                  <th className="px-3 py-2.5">Returned</th>
                  <th className="px-3 py-2.5">Damaged</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {analytics.mostConsumedMaterials.map((m, idx) => (
                  <tr key={`${m.resourceName}_${m.unit}_${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white">
                      {m.resourceName}
                      {m.resourceCode && (
                        <span className="ml-1.5 text-[10px] font-semibold text-slate-400">
                          {m.resourceCode}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500 capitalize">{m.unit}</td>
                    <td className="px-3 py-2.5 font-semibold">{m.requestedQty}</td>
                    <td className="px-3 py-2.5 font-semibold text-teal-600 dark:text-teal-400">
                      {m.approvedQty}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-cyan-600 dark:text-cyan-400">
                      {m.issuedQty}
                    </td>
                    <td className="px-3 py-2.5 font-black text-emerald-600 dark:text-emerald-400">
                      {m.consumedQty}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {m.returnedQty}
                    </td>
                    <td className="px-3 py-2.5 text-rose-600 dark:text-rose-400 font-semibold">
                      {m.damagedQty}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* City Utilization Breakdown (System Admin & Multi-City View) */}
      {(analytics.byCityUtilization ?? []).length > 0 && (
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            City-Level Resource Fulfillment &amp; Shortage Frequency
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                <tr>
                  <th className="px-3 py-2.5">City</th>
                  <th className="px-3 py-2.5">Requests</th>
                  <th className="px-3 py-2.5">Approved</th>
                  <th className="px-3 py-2.5">Fulfilled</th>
                  <th className="px-3 py-2.5">Shortages</th>
                  <th className="px-3 py-2.5">Damage Events</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {analytics.byCityUtilization.map((row) => (
                  <tr key={row.city}>
                    <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white">
                      {row.city}
                    </td>
                    <td className="px-3 py-2.5">{row.requestCount}</td>
                    <td className="px-3 py-2.5 text-teal-600 dark:text-teal-400 font-semibold">
                      {row.approvedCount}
                    </td>
                    <td className="px-3 py-2.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                      {row.fulfilledCount}
                    </td>
                    <td className="px-3 py-2.5 text-amber-600 dark:text-amber-400 font-semibold">
                      {row.shortageCount}
                    </td>
                    <td className="px-3 py-2.5 text-rose-600 dark:text-rose-400 font-semibold">
                      {row.damageEvents}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Externally Sourced Allocations Table (Unit-Safe) */}
      {(analytics.externalItemsSummary ?? []).length > 0 && (
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            Externally Sourced Allocations (Tracked Independently from Warehouse Stock)
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                <tr>
                  <th className="px-3 py-2.5">Resource</th>
                  <th className="px-3 py-2.5">City</th>
                  <th className="px-3 py-2.5">Unit</th>
                  <th className="px-3 py-2.5">Confirmed Supply</th>
                  <th className="px-3 py-2.5">Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {analytics.externalItemsSummary.map((ex, idx) => (
                  <tr key={`${ex.resourceName}_${idx}`}>
                    <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white">
                      {ex.resourceName}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{ex.city}</td>
                    <td className="px-3 py-2.5 text-slate-500 capitalize">{ex.unit}</td>
                    <td className="px-3 py-2.5 font-semibold text-indigo-600 dark:text-indigo-400">
                      {ex.confirmedQty}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-teal-600 dark:text-teal-400">
                      {ex.issuedQty}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Methodology Transparency Footer */}
      {analytics.methodology && (
        <div className="flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3 text-[11px] text-slate-500 dark:text-slate-400">
          <Info className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-slate-700 dark:text-slate-300">
              Calculation Methodology:
            </span>{" "}
            Approval Denominator: {analytics.methodology.approvalRateDenominator}. Fulfillment
            Denominator: {analytics.methodology.fulfillmentRateDenominator}.{" "}
            {analytics.methodology.unitIntegrityNote}
          </div>
        </div>
      )}
    </div>
  );
}
