import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, Search } from 'lucide-react';
import { api, apiMode } from '../api/client';
import { mockSchools } from '../api/mock';
import { useAsync, useLiveRefresh } from '../hooks/useAsync';
import { useAuth } from '../auth/AuthContext';
import { loadActivity, loadRequirements, loadSchools } from '../data/liveAnalytics';
import type { Requirement, SchoolResource } from '../types';
import {
  GovAlert,
  ActivityTimeline,
  CardBody,
  GovBadge,
  GovCard,
  GovField,
  GovFilterPanel,
  GovPageHeader,
  GovTable,
  inputCls,
  CardHeader,
} from '../components/GovUI';
import {
  BarChartCard,
  LineChartCard,
  CHART_COLORS,
} from '../components/ChartComponents';
import {
  computePriorityScore,
  PriorityRankingCard,
} from '../components/PriorityComponents';

// ─── Science Resource Gap Analysis Page ──────────────────────────────────────

export function GapAnalysisPage() {
  const { user } = useAuth();
  return user?.role === 'SCHOOL' ? <SchoolGapAnalysisPage /> : <PortfolioGapAnalysisPage />;
}

function PortfolioGapAnalysisPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [school, setSchool] = useState<string | null>(() => params.get('school'));
  const requirements = useAsync(() => loadRequirements());
  const schoolDirectory = useAsync(loadSchools);
  const activity = useAsync(() => loadActivity(requirements.data ?? []), [requirements.data]);
  useLiveRefresh(requirements.reload, schoolDirectory.reload, activity.reload);
  const all = requirements.data ?? [];
  const schools = (schoolDirectory.data ?? []).map((s) => [s.school_id, s.school_name] as const).sort((a, b) => a[1].localeCompare(b[1]));
  const selectedSchool = school ?? (requirements.data?.length === 0 && (user?.role === 'ADMIN' || user?.role === 'FIELD_COORDINATOR') ? schools[0]?.[0] ?? '' : '');
  const rows = selectedSchool ? all.filter((r) => r.school_id === selectedSchool) : all;
  const categories = new Map<string, number>();
  const priorities = new Map<string, number>();
  const months = new Map<string, number>();
  for (const row of rows) {
    categories.set(row.category_name, (categories.get(row.category_name) ?? 0) + Number(row.gap_qty));
    priorities.set(row.priority_class, (priorities.get(row.priority_class) ?? 0) + 1);
    if (row.created_at) {
      const month = row.created_at.slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
    }
  }
  return <>
    <GovPageHeader title="Science Resource Gap Analysis" description="Verified resource requirements available to your profile." />
    <GovFilterPanel>
      <GovField label="School" htmlFor="portfolio-school">
        <select id="portfolio-school" className={inputCls} value={selectedSchool} onChange={(e) => setSchool(e.target.value)}>
          <option value="">All available schools</option>
          {schools.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </GovField>
    </GovFilterPanel>
    {schoolDirectory.error && <GovAlert tone="warning">School directory could not be loaded. <button className="underline" onClick={schoolDirectory.reload}>Retry</button></GovAlert>}
    {selectedSchool && (user?.role === 'ADMIN' || user?.role === 'FIELD_COORDINATOR') && <SchoolGapAnalysisPage key={selectedSchool} schoolOverride={selectedSchool} embedded />}
    {requirements.data?.length === 0 && !selectedSchool && <GovAlert tone="info" className="mb-4">No verified resource requirements are available in this view. Select a school to see its assessment status where available.</GovAlert>}
    {requirements.loading && !requirements.data && <GovAlert tone="info">Loading resource requirements…</GovAlert>}
    {requirements.error && <GovAlert tone="error">{requirements.error} <button className="underline" onClick={requirements.reload}>Retry</button></GovAlert>}
    {(!selectedSchool || user?.role === 'NGO') && <>
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 my-5">
      <BarChartCard label="Deficit units by resource category" data={[...categories].map(([name, gap]) => ({ name, gap }))} categoryKey="name"
        series={[{ dataKey: 'gap', name: 'Deficit units', color: CHART_COLORS.red }]} height={250} />
      <BarChartCard label="Requirements by priority" data={['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((name) => ({ name, count: priorities.get(name) ?? 0 }))} categoryKey="name"
        series={[{ dataKey: 'count', name: 'Requirements', color: CHART_COLORS.primary }]} height={250} />
      <LineChartCard label="Requirements recorded by month" data={[...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }))} xKey="month"
        series={[{ dataKey: 'count', name: 'Requirements', color: CHART_COLORS.primary }]} height={250} yDomain={[0, 'auto']} />
    </div>
    <GovCard className="mb-5">
      <CardHeader title="Resource requirements" subtitle="Latest verified requirements in the selected view" />
      <GovTable rows={rows} rowKey={(r) => r.requirement_id} columns={[
        { key: 'school_name', label: 'School' }, { key: 'resource_name', label: 'Resource' },
        { key: 'gap_qty', label: 'Deficit units' },
        { key: 'priority_class', label: 'Priority', render: (r) => <GovBadge value={r.priority_class} type="priority" /> },
        { key: 'status', label: 'Status', render: (r) => <GovBadge value={r.status} /> },
      ]} />
    </GovCard>
    <GovCard><CardHeader title="Recent recorded activity" subtitle="Interventions and requirement records" /><CardBody>
      <ActivityTimeline items={activity.data ?? []} />
    </CardBody></GovCard>
    </>}
  </>;
}

function SchoolGapAnalysisPage({ schoolOverride, embedded = false }: { schoolOverride?: string; embedded?: boolean }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const ownSchools = useAsync(() => user?.role === 'SCHOOL' && !user.school_id ? loadSchools() : Promise.resolve([]), [user?.role, user?.school_id]);
  const [searchParams] = useSearchParams();
  const [schoolInput, setSchoolInput] = useState(searchParams.get('school') ?? '');
  const [selectedSchool, setSelectedSchool] = useState(searchParams.get('school') ?? (apiMode === 'mock' ? 'sch-001' : ''));
  const schoolId = schoolOverride ?? (user?.role === 'SCHOOL' ? (user.school_id || ownSchools.data?.[0]?.school_id || '') : selectedSchool);

  const history = useAsync(
    () =>
      !schoolId
        ? Promise.resolve({ assessments: [] })
        : apiMode === 'mock'
        ? api.assessments.list(schoolId).then((p) => ({ assessments: p.data }))
        : api.reports.schoolHistory(schoolId),
    [schoolId],
  );

  // Refresh while the page is visible so newly verified assessments appear.
  useEffect(() => {
    if (!schoolId || apiMode !== 'live') return;
    const refresh = () => { if (document.visibilityState === 'visible') history.reload(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [schoolId, history.reload]);

  type RawHistory = {
    assessments?: Array<{
      assessment_id: string;
      status: string;
      assessment_date: string;
      resources?: Array<
        | SchoolResource
        | {
            school_resource: SchoolResource;
            resource_name?: string;
            category_name?: string;
            gap?: { gap_qty: number; gap_ratio: number } | null;
            resource_state?: 'Adequate' | 'Gap';
          }
      >;
    }>;
  };
  const raw = history.data as RawHistory | null;
  const assessments = [...(raw?.assessments ?? [])]
    .sort((a, b) => b.assessment_date.localeCompare(a.assessment_date));
  const verified = assessments.filter((a) => a.status === 'VERIFIED');
  const latest = verified[0] ?? assessments.find((a) => a.status === 'SUBMITTED' || a.status === 'DRAFT');
  const isPreview = Boolean(latest && latest.status !== 'VERIFIED');

  const rows = (latest?.resources ?? []).map((item) => {
    const resource = 'school_resource' in item ? {
        ...item.school_resource,
        resource_name: item.resource_name,
        category_name: item.category_name,
        gap: item.gap,
        resource_state: item.resource_state,
      } : item as SchoolResource & {
      category_name?: string;
      gap?: { gap_qty: number; gap_ratio: number } | null;
      resource_state?: 'Adequate' | 'Gap';
    };
    const required = Number(resource.required_qty);
    const gapQty = Math.max(required - Number(resource.functional_qty), 0);
    return {
      ...resource,
      gap: resource.gap ?? { gap_qty: gapQty, gap_ratio: required > 0 ? gapQty / required : 0 },
      resource_state: resource.resource_state ?? (gapQty > 0 ? 'Gap' as const : 'Adequate' as const),
    };
  });
  const monthly = new Map<string, number>();
  for (const assessment of verified) {
    const month = assessment.assessment_date.slice(0, 7);
    if (monthly.has(month)) continue;
    const total = (assessment.resources ?? []).reduce((sum, item) => {
      const resource = 'school_resource' in item ? item.school_resource : item;
      return sum + Math.max(0, Number(resource.required_qty) - Number(resource.functional_qty));
    }, 0);
    monthly.set(month, total);
  }
  const trend = [...monthly].sort(([a], [b]) => a.localeCompare(b)).map(([month, gap]) => ({ month, gap }));

  return (
    <>
      {!embedded && <GovPageHeader
        title="Science Resource Gap Analysis"
        description="Institutional deficit evaluation comparing mandatory curriculum norms against available functional lab equipment."
      />}

      {apiMode === 'live' && (
        <GovAlert tone="info" className="mb-4">
          Official deficits use verified assessments. When none are verified, the latest draft or submission is shown as a preview.
        </GovAlert>
      )}

      {!embedded && <GovFilterPanel>
        {user?.role === 'SCHOOL' ? (
          <div><p className="text-sm font-semibold">{user.school_name || 'Your school'}</p>
            <p className="text-xs text-[#4b6077]">{user.udise_code ? `UDISE: ${user.udise_code}` : 'School assessment overview'}</p></div>
        ) : apiMode === 'mock' ? (
          <GovField label="Select School Institution" htmlFor="gap-school">
            <select
              id="gap-school"
              className={inputCls}
              value={schoolId}
              onChange={(e) => setSelectedSchool(e.target.value)}
            >
              {mockSchools.map((s) => (
                <option key={s.school_id} value={s.school_id}>
                  {s.school_name} ({s.district})
                </option>
              ))}
            </select>
          </GovField>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); setSelectedSchool(schoolInput.trim()); }} className="flex items-end gap-3">
          <GovField label="Enter School Identification Code" htmlFor="gap-school">
            <input
              id="gap-school"
              className={inputCls}
              value={schoolInput}
              onChange={(e) => setSchoolInput(e.target.value)}
              placeholder="Enter a school ID or UDISE code"
            />
          </GovField>
          <button type="submit" className="rounded bg-[#0f3460] px-4 py-2 text-white">Load school</button>
          </form>
        )}
      </GovFilterPanel>}

      {history.loading && schoolId && !history.data && <GovAlert tone="info" className="mb-4">Loading school assessment history…</GovAlert>}
      {history.error && <GovAlert tone="error" className="mb-4">{history.error} <button type="button" className="ml-2 underline" onClick={history.reload}>Retry</button></GovAlert>}
      {user?.role === 'SCHOOL' && !schoolId && (
        <GovAlert tone="warning" className="mb-4">Your account has no assigned school. Contact your administrator to link the school profile.</GovAlert>
      )}
      {isPreview && latest && (
        <GovAlert tone="warning" className="mb-4">
          Preview of the latest {latest.status.toLowerCase()} assessment. These figures become official after Admin verification.{' '}
          <button type="button" className="underline" onClick={() => navigate('/assessments')}>Open assessments</button>
        </GovAlert>
      )}

      {/* ── Category deficit bar chart + trend line ────────────────────────── */}
      {(() => {
        // Build per-category gap totals from the latest verified assessment rows
        const catMap: Record<string, { required: number; gap: number }> = {};
        rows.forEach((r) => {
          const cat = r.category_name ?? 'Other';
          catMap[cat] ??= { required: 0, gap: 0 };
          catMap[cat].required += r.required_qty ?? 0;
          catMap[cat].gap      += r.gap?.gap_qty ?? 0;
        });

        const catData = Object.entries(catMap)
              .map(([name, v]) => ({
                name,
                required: v.required,
                functional: Math.max(0, v.required - v.gap),
                gap: v.gap,
              }))
              .filter((d) => d.required > 0);

        return (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 mb-5">
            <BarChartCard
              label={isPreview ? 'Provisional deficit by category' : 'Resource deficit by category — functional vs. gap'}
              data={catData}
              categoryKey="name"
              series={[
                { dataKey: 'functional', name: 'Functional',  color: CHART_COLORS.green,   stackId: 'inv' },
                { dataKey: 'gap',        name: 'Gap (deficit)', color: CHART_COLORS.red,   stackId: 'inv' },
              ]}
              layout="horizontal"
              height={250}
              showLegend
              emptyMessage="Select a school above — the category breakdown will appear once a verified assessment is loaded."
            />

            <LineChartCard
              label="Verified gap quantity — monthly trend"
              data={trend}
              xKey="month"
              series={[
                { dataKey: 'gap', name: 'Total deficit units', color: CHART_COLORS.primary },
              ]}
              height={250}
              yDomain={[0, 'auto']}
              emptyMessage="Monthly trend data will appear once historical assessments are available."
            />
          </div>
        );
      })()}

      {latest ? (
        <GovCard>
          <CardHeader
            title={isPreview ? 'Provisional Resource Gap Preview' : 'Curriculum Resource Norms vs Functional Inventory'}
            subtitle={`Assessment Ref: ${latest.assessment_id} · Inspected on ${latest.assessment_date} · Status: ${latest.status}`}
          />
          <GovTable
            rows={rows}
            rowKey={(r) => r.school_resource_id}
            columns={[
              { key: 'resource_name', label: 'Resource Equipment' },
              {
                key: 'required_qty',
                label: 'Norm Required',
                render: (r) => (
                  <span className="tabular-nums font-semibold text-[#0f2540]">{r.required_qty}</span>
                ),
              },
              {
                key: 'available_qty',
                label: 'Total Present',
                render: (r) => <span className="tabular-nums text-[#4b6077]">{r.available_qty}</span>,
              },
              {
                key: 'functional_qty',
                label: 'Functional',
                render: (r) => (
                  <span className="tabular-nums font-semibold text-[#128807]">{r.functional_qty}</span>
                ),
              },
              {
                key: 'gap_qty',
                label: 'Deficit Qty',
                render: (r) => (
                  <span
                    className={`tabular-nums font-bold ${
                      (r.gap?.gap_qty ?? 0) > 0 ? 'text-[#dc2626]' : 'text-[#4b6077]'
                    }`}
                  >
                    {r.gap?.gap_qty ?? 0}
                  </span>
                ),
              },
              {
                key: 'gap_ratio',
                label: 'Deficit Ratio',
                render: (r) =>
                  r.gap ? (
                    <span className="tabular-nums text-xs font-semibold text-[#4b6077]">
                      {(r.gap.gap_ratio * 100).toFixed(1)}%
                    </span>
                  ) : (
                    '0.0%'
                  ),
              },
              {
                key: 'condition_rating',
                label: 'Condition',
                render: (r) => (
                  <span className="text-xs uppercase font-medium text-[#4b6077]">
                    {r.condition_rating.replace(/_/g, ' ')}
                  </span>
                ),
              },
              {
                key: 'resource_state',
                label: 'Classification',
                render: (r) =>
                  r.resource_state ? (
                    <GovBadge value={r.resource_state} />
                  ) : (
                    <span className="text-xs text-[#9ca3af] italic">Awaiting evaluation</span>
                  ),
              },
            ]}
            emptyText="No resource entries recorded in this verified assessment."
          />
        </GovCard>
      ) : (
        schoolId && !history.loading &&
        !history.error && (
          <GovAlert tone="info">
            No assessment is available for this school yet.
            {user?.role === 'SCHOOL' && <button type="button" className="ml-2 underline" onClick={() => navigate(`/assessments/new?school=${encodeURIComponent(schoolId)}`)}>Record an assessment</button>}
          </GovAlert>
        )
      )}
      {assessments.length > 0 && <GovCard className="mt-5">
        <CardHeader title="Assessment activity" subtitle="Recorded inspections and their current verification status" />
        <CardBody><ActivityTimeline items={assessments.slice(0, 8).map((a) => ({
          id: a.assessment_id, at: a.assessment_date, actor: 'School assessment',
          text: `Assessment ${a.assessment_id.slice(0, 8)} · ${a.status}`,
          kind: a.status === 'VERIFIED' ? 'success' : 'info',
        }))} /></CardBody>
      </GovCard>}
    </>
  );
}

// ─── Priority Rankings Page ──────────────────────────────────────────────────

const PAGE_SIZE = 10;

const ALL_STATUSES = [
  'OPEN', 'UNDER_REVIEW', 'ACCEPTED', 'IN_PROGRESS',
  'PARTIALLY_COMPLETED', 'COMPLETED', 'NOT_FEASIBLE', 'DISPUTED', 'CLOSED',
] as const;

export function PriorityPage() {
  const navigate = useNavigate();

  // ── URL-persisted filter + pagination state ────────────────────────────────
  const [searchParams, setSearchParams] = useSearchParams();
  const q        = searchParams.get('q')        ?? '';
  const priority = searchParams.get('priority') ?? '';
  const status   = searchParams.get('status')   ?? '';
  const district = searchParams.get('district') ?? '';
  const page     = Math.max(1, Number(searchParams.get('page') ?? '1'));

  function setParam(key: string, value: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) { next.set(key, value); } else { next.delete(key); }
      if (key !== 'page') next.delete('page'); // reset page on filter change
      return next;
    }, { replace: true });
  }

  // ── Data fetch — generous page, client handles the rest ───────────────────
  const reqQuery = useAsync(
    () => loadRequirements().then((data) => ({ data })),
    [], // fetch once; all filtering/sorting is client-side
  );
  useLiveRefresh(reqQuery.reload);

  const allRows: Requirement[] = reqQuery.data?.data ?? [];

  // ── Derive display score (recompute from breakdown when available) ─────────
  function scoreOf(r: Requirement): number {
    return r.breakdown ? computePriorityScore(r.breakdown) : Math.round(r.final_score);
  }

  // ── Client-side filter pipeline ───────────────────────────────────────────
  const filtered = useMemo(() => {
    let rows = [...allRows];

    // 1. Sort: score desc, then id asc (stable tiebreaker)
    rows.sort((a, b) => {
      const diff = scoreOf(b) - scoreOf(a);
      return diff !== 0 ? diff : a.requirement_id.localeCompare(b.requirement_id);
    });

    // 2. Priority filter
    if (priority) rows = rows.filter((r) => r.priority_class === priority);

    // 3. Status filter
    if (status) rows = rows.filter((r) => r.status === status);

    // 4. District filter
    if (district) rows = rows.filter((r) => r.district === district);

    // 5. Free-text search across key fields
    if (q.trim()) {
      const lower = q.trim().toLowerCase();
      rows = rows.filter((r) =>
        r.school_name.toLowerCase().includes(lower)      ||
        r.resource_name.toLowerCase().includes(lower)    ||
        r.district.toLowerCase().includes(lower)         ||
        r.requirement_id.toLowerCase().includes(lower)   ||
        r.category_name.toLowerCase().includes(lower),
      );
    }

    return rows;
  }, [allRows, q, priority, status, district]);

  // Unique districts for the dropdown (from full unfiltered set)
  const districtChoices = useMemo(
    () => [...new Set(allRows.map((r) => r.district))].sort(),
    [allRows],
  );

  // ── Pagination ─────────────────────────────────────────────────────────────
  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const pageRows   = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // shared select style — smaller than the full inputCls, matches filter bar
  const selectCls = `
    appearance-none pl-3 pr-7 py-1.5 text-sm
    border border-[#d1d5db] rounded bg-white text-[#374151]
    focus:outline-none focus:ring-2 focus:ring-[#1b3f73] focus:border-[#1b3f73]
    cursor-pointer
  `;

  return (
    <>
      {/* ── Page header ───────────────────────────────────────────────── */}
      <div className="mb-5">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="mb-1">
          <ol className="flex items-center gap-1.5 text-xs text-[#6b7c93]">
            <li>Administrator</li>
            <li aria-hidden="true" className="text-[#d1d5db]">›</li>
            <li className="font-semibold text-[#0f2540]">Priority Rankings</li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-baseline gap-3">
          <h1
            className="text-[#0f2540] leading-tight"
            style={{
              fontFamily: "'Source Serif 4', Georgia, 'Times New Roman', serif",
              fontSize: 'clamp(1.25rem, 3vw, 1.75rem)',
              fontWeight: 700,
            }}
          >
            Priority Rankings
          </h1>
          {!reqQuery.loading && (
            <span className="text-sm text-[#6b7c93] tabular-nums">
              {totalCount} requirement{totalCount !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        <p className="text-sm text-[#4b6077] mt-1 max-w-2xl leading-relaxed">
          Score (0–100) combines severity, importance, students affected,
          alternative availability and condition.
        </p>
      </div>

      {/* ── Filter bar ────────────────────────────────────────────────── */}
      <div className="bg-white border border-[#e5e7eb] rounded-md px-4 py-3 mb-5 flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9ca3af] pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="Search schools, requirements…"
            aria-label="Search requirements"
            className="pl-8 pr-3 py-1.5 text-sm border border-[#d1d5db] rounded bg-white text-[#374151] placeholder:text-[#9ca3af] focus:outline-none focus:ring-2 focus:ring-[#1b3f73] w-52"
          />
        </div>

        {/* Priority */}
        <div className="relative">
          <select
            value={priority}
            onChange={(e) => setParam('priority', e.target.value)}
            aria-label="Filter by priority"
            className={selectCls}
          >
            <option value="">All priorities</option>
            {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((v) => (
              <option key={v} value={v}>{v[0] + v.slice(1).toLowerCase()}</option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#6b7280]" aria-hidden="true" />
        </div>

        {/* Status */}
        <div className="relative">
          <select
            value={status}
            onChange={(e) => setParam('status', e.target.value)}
            aria-label="Filter by status"
            className={selectCls}
          >
            <option value="">All statuses</option>
            {ALL_STATUSES.map((v) => (
              <option key={v} value={v}>{v.replace(/_/g, ' ')}</option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#6b7280]" aria-hidden="true" />
        </div>

        {/* District */}
        <div className="relative">
          <select
            value={district}
            onChange={(e) => setParam('district', e.target.value)}
            aria-label="Filter by district"
            className={selectCls}
          >
            <option value="">All districts</option>
            {districtChoices.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#6b7280]" aria-hidden="true" />
        </div>
      </div>

      {/* ── Error state ───────────────────────────────────────────────── */}
      {reqQuery.error && (
        <GovAlert tone="error" className="mb-5">{reqQuery.error}</GovAlert>
      )}

      {/* ── Loading skeleton ──────────────────────────────────────────── */}
      {reqQuery.loading && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading requirements">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-white border border-[#e5e7eb] rounded-md h-40 animate-pulse"
              style={{ opacity: 1 - i * 0.2 }}
            />
          ))}
        </div>
      )}

      {/* ── Ranked card list ──────────────────────────────────────────── */}
      {!reqQuery.loading && (
        <>
          {pageRows.length === 0 ? (
            <div className="bg-white border border-[#e5e7eb] rounded-md px-6 py-12 text-center">
              <p className="text-sm text-[#6b7c93] italic">
                No requirements match the active filters.
                {(q || priority || status || district) && (
                  <> {' '}
                    <button
                      type="button"
                      onClick={() => setSearchParams({}, { replace: true })}
                      className="text-[#1b3f73] underline underline-offset-2 hover:text-[#0f3460] cursor-pointer"
                    >
                      Clear all filters
                    </button>
                  </>
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pageRows.map((r, idx) => (
                <PriorityRankingCard
                  key={r.requirement_id}
                  rank={(page - 1) * PAGE_SIZE + idx + 1}
                  requirementId={r.requirement_id}
                  resourceName={r.resource_name}
                  gapQty={r.gap_qty}
                  schoolName={r.school_name}
                  district={r.district}
                  priorityClass={r.priority_class}
                  status={r.status}
                  score={scoreOf(r)}
                  breakdown={r.breakdown}
                  onView={() => navigate(`/requirements/${r.requirement_id}`)}
                />
              ))}
            </div>
          )}

          {/* ── Pagination footer ──────────────────────────────────────── */}
          {totalCount > 0 && (
            <div className="flex items-center justify-between mt-4 text-xs text-[#6b7c93]">
              <span className="tabular-nums">
                {totalCount} record{totalCount !== 1 ? 's' : ''}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setParam('page', String(page - 1))}
                  aria-label="Previous page"
                  className="px-1.5 py-0.5 rounded hover:bg-[#f3f4f6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  ‹
                </button>
                <span className="px-2 tabular-nums">Page {page} of {totalPages}</span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setParam('page', String(page + 1))}
                  aria-label="Next page"
                  className="px-1.5 py-0.5 rounded hover:bg-[#f3f4f6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  ›
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
