import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  FileText,
  Layers,
  School as SchoolIcon,
  ShieldAlert,
} from 'lucide-react';
import {
  BarChartCard,
  DonutChartCard,
  CHART_COLORS,
} from '../components/ChartComponents';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useAsync, useLiveRefresh } from '../hooks/useAsync';
import { loadActivity, loadAssessmentActivity, loadCoordinatorTasks, loadRecordAudit, loadRequirements, loadSchoolAssessments, loadSchools } from '../data/liveAnalytics';
import type { Assessment, Requirement, School, Task, UserSession } from '../types';
import {
  ActivityTimeline,
  CardBody,
  CardHeader,
  GovAlert,
  GovBadge,
  GovButton,
  GovCard,
  GovPageHeader,
  GovProgress,
  GovTable,
  PriorityBreakdown,
  RequirementDrawer,
  StatCard,
  type ActivityItem,
} from '../components/GovUI';

export function DashboardPage() {
  const { user } = useAuth();
  const [selectedReq, setSelectedReq] = useState<Requirement | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  // Common queries across views
  const schoolsQuery = useAsync(loadSchools);
  const requirementsQuery = useAsync(() => loadRequirements());
  const activityQuery = useAsync(() => user?.role === 'ADMIN' || user?.role === 'FIELD_COORDINATOR' ? Promise.resolve([]) : loadActivity(requirementsQuery.data ?? []), [requirementsQuery.data, user?.role]);
  const assessmentActivity = useAsync(() => loadAssessmentActivity(user?.role === 'SCHOOL' ? user.school_id : undefined), [user?.role, user?.school_id]);
  const audit = useAsync(() => user?.role === 'ADMIN' ? loadRecordAudit() : Promise.resolve([]), [user?.role]);
  const fieldAssessments = useAsync(() => user?.role === 'FIELD_COORDINATOR' ? loadSchoolAssessments(schoolsQuery.data ?? []) : Promise.resolve([]), [user?.role, schoolsQuery.data]);
  const fieldTasks = useAsync(() => user?.role === 'FIELD_COORDINATOR' ? loadCoordinatorTasks() : Promise.resolve([]), [user?.role]);
  useLiveRefresh(schoolsQuery.reload, requirementsQuery.reload, activityQuery.reload, assessmentActivity.reload, audit.reload, fieldTasks.reload);
  const activity = user?.role === 'ADMIN' ? (audit.data ?? []) : (activityQuery.data ?? []);

  async function handleAccept(req: Requirement) {
    try {
      await api.requirements.accept(req.requirement_id, req.version);
      setFeedbackNotice(`Successfully accepted intervention for ${req.resource_name} (${req.requirement_id}).`);
      setSelectedReq(null);
      requirementsQuery.reload();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Intervention updated.';
      setFeedbackNotice(`Intervention updated: ${msg}`);
    }
  }

  const allSchools: School[] = schoolsQuery.data ?? [];
  const allReqs: Requirement[] = requirementsQuery.data ?? [];

  return (
    <>
      {(schoolsQuery.error || requirementsQuery.error) && <GovAlert tone="warning" className="mb-4">
        {schoolsQuery.error || requirementsQuery.error} <button className="underline" onClick={() => { schoolsQuery.reload(); requirementsQuery.reload(); }}>Retry</button>
      </GovAlert>}
      {audit.error && <GovAlert tone="warning" className="mb-4">Record activity could not be loaded. <button className="underline" onClick={audit.reload}>Retry</button></GovAlert>}
      {feedbackNotice && (
        <div className="mb-4 flex items-center justify-between bg-[#eef6ef] border border-[#128807] px-4 py-2.5 rounded-sm text-xs text-[#0a5204]">
          <span className="font-semibold">{feedbackNotice}</span>
          <button
            type="button"
            onClick={() => setFeedbackNotice(null)}
            className="text-[#0a5204] font-bold hover:underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Render role-specific workspace */}
      {user?.role === 'SCHOOL' && (
        <SchoolDashboard
          user={user}
          schools={allSchools}
          requirements={allReqs}
          activity={[...(assessmentActivity.data ?? []), ...activity].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)}
          onSelectReq={setSelectedReq}
        />
      )}

      {user?.role === 'NGO' && (
        <NgoDashboard
          requirements={allReqs}
          activity={activity}
          onSelectReq={setSelectedReq}
        />
      )}

      {user?.role === 'ADMIN' && (
        <AdminDashboard
          schools={allSchools}
          requirements={allReqs}
          activity={activity}
          onSelectReq={setSelectedReq}
        />
      )}

      {user?.role === 'FIELD_COORDINATOR' && (
        <FieldCoordinatorDashboard
          schools={allSchools}
          requirements={allReqs}
          assessments={fieldAssessments.data ?? []}
          tasks={fieldTasks.data ?? []}
          activity={[...(fieldAssessments.data ?? []).map((a): ActivityItem => ({
            id: a.assessment_id, at: a.verified_at ?? a.created_at ?? a.assessment_date,
            actor: a.school_name ?? 'Assigned school', text: `Assessment ${a.assessment_id.slice(0, 8)} · ${a.status}`,
            kind: a.status === 'VERIFIED' ? 'success' : 'info',
          })), ...(fieldTasks.data ?? []).map((t): ActivityItem => ({
            id: `task-${t.task_id}`, at: t.updated_at, actor: t.school_name ?? 'Assigned task',
            text: `${t.task_title} · ${t.task_status}`, kind: 'info',
          }))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)}
          onSelectReq={setSelectedReq}
        />
      )}
      {user?.role === 'FIELD_COORDINATOR' && (fieldAssessments.error || fieldTasks.error) && <GovAlert tone="warning" className="mb-4">
        {fieldAssessments.error || fieldTasks.error} <button className="underline" onClick={() => { fieldAssessments.reload(); fieldTasks.reload(); }}>Retry</button>
      </GovAlert>}

      <GovCard className="mb-5">
        <CardHeader title="Requirement lifecycle" subtitle="Current recorded requirements in your profile's view" />
        <CardBody>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
            {['OPEN', 'UNDER_REVIEW', 'ACCEPTED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED', 'COMPLETED', 'NOT_FEASIBLE', 'DISPUTED', 'CLOSED'].map((status) => (
              <div key={status} className="rounded border border-[#d1d5db] bg-[#f8fafc] p-3">
                <p className="text-[11px] text-[#4b6077]">{status.replace(/_/g, ' ')}</p>
                <p className="text-lg font-bold text-[#0f3460]">{allReqs.filter((r) => r.status === status).length}</p>
              </div>
            ))}
          </div>
        </CardBody>
      </GovCard>

      {/* Interactive Quick-View Drawer for Requirements */}
      <RequirementDrawer
        req={
          selectedReq
            ? {
                requirement_id: selectedReq.requirement_id,
                school_id: selectedReq.school_id,
                school_name: selectedReq.school_name,
                district: selectedReq.district,
                resource_name: selectedReq.resource_name,
                category_name: selectedReq.category_name,
                gap_qty: selectedReq.gap_qty,
                gap_ratio: selectedReq.gap_ratio,
                final_score: selectedReq.final_score,
                priority_class: selectedReq.priority_class,
                status: selectedReq.status,
                assigned_ngo: selectedReq.assigned_ngo,
                created_at: selectedReq.created_at,
                breakdown: selectedReq.breakdown,
              }
            : null
        }
        onClose={() => setSelectedReq(null)}
        onAccept={(r) => {
          const match = allReqs.find((x) => x.requirement_id === r.requirement_id);
          if (match) handleAccept(match);
        }}
        onNavigateFull={(reqId) => {
          setSelectedReq(null);
          window.location.hash = `#/requirements/${reqId}`;
        }}
      />
    </>
  );
}

/* ===========================================================================
   1. SCHOOL DASHBOARD WORKSPACE
   =========================================================================== */
function SchoolDashboard({
  user,
  schools,
  requirements,
  activity,
  onSelectReq,
}: {
  user: UserSession | null;
  schools: School[];
  requirements: Requirement[];
  activity: ActivityItem[];
  onSelectReq: (r: Requirement) => void;
}) {
  const navigate = useNavigate();
  const school =
    schools.find((s) => s.school_id === user?.school_id) ??
    schools.find((s) => user?.user_id && s.user_id === user.user_id) ??
    schools.find((s) => user?.email && s.user_id === user.user_id) ??
    schools.find((s) => user?.full_name && s.school_name.toLowerCase().includes(user.full_name.toLowerCase()));

  const schoolReqs = school ? requirements.filter(
    (r) => r.school_id === school.school_id || r.school_name === school.school_name,
  ) : [];
  const openReqs = schoolReqs.filter((r) => !['COMPLETED', 'CLOSED'].includes(r.status));
  const avgScore = schoolReqs.length
    ? (schoolReqs.reduce((acc, cur) => acc + Number(cur.final_score), 0) / schoolReqs.length).toFixed(1)
    : null;

  // Dynamic category breakdown for this school
  const categories = useMemo(() => {
    const map = new Map<string, { totalGap: number; count: number; ratio: number }>();
    for (const r of schoolReqs) {
      const cur = map.get(r.category_name) ?? { totalGap: 0, count: 0, ratio: 0 };
      cur.totalGap += Number(r.gap_qty);
      cur.ratio += Number(r.gap_ratio);
      cur.count += 1;
      map.set(r.category_name, cur);
    }
    return Array.from(map.entries()).map(([name, data]) => ({
        name,
        gap: Math.round(100 * data.ratio / data.count),
        note: `${data.totalGap} deficit units across ${data.count} requirements`,
      }));
  }, [schoolReqs]);

  if (!school) {
    return <><GovPageHeader title="School dashboard" description="Your school profile and verified assessment data." /><GovAlert tone="info">No school profile is linked to this account yet. Contact an administrator to link your account to a school.</GovAlert></>;
  }

  return (
    <>
      <GovPageHeader
        title={school.school_name}
        description={`UDISE: ${school.udise_code || 'Not recorded'} · ${school.district}, ${school.state} · Category: ${school.school_type ? `${school.school_type} School` : 'School'}`}
        actions={
          <div className="flex items-center gap-2">
            <GovButton variant="secondary" onClick={() => navigate('/gap-analysis')}>
              View Gap Analysis
            </GovButton>
            <GovButton variant="primary" onClick={() => navigate('/assessments')}>
              Record Assessment
            </GovButton>
          </div>
        }
      />

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        <StatCard
          label="Verified resource requirements"
          value={schoolReqs.length}
          note="Based on records available to your account"
        />
        <StatCard
          label="Composite school gap score"
          value={avgScore ? `${avgScore} / 100` : undefined}
          emptyText="Score appears after a verified assessment creates requirements."
          note={avgScore ? `Deficit Severity: ${Number(avgScore) >= 80 ? 'Critical Urgency' : Number(avgScore) >= 60 ? 'High Urgency' : 'Moderate'}` : undefined}
        />
        <StatCard
          label="Open resource requirements"
          value={openReqs.length}
          note="Active gaps awaiting or undergoing intervention"
        />
        <StatCard
          label="Enrolled student strength"
          value={school.student_strength_total ?? undefined}
          emptyText="Student strength has not been recorded."
        />
      </div>

      {/* Main Grid: School Requirements List + Deficit Progress by Category */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        {/* Left 2 Cols: School Resource Requirements */}
        <GovCard className="xl:col-span-2">
          <CardHeader
            title="School resource requirements"
            subtitle="Verified science laboratory requirements raised from official assessments"
            actions={
              <button
                type="button"
                onClick={() => navigate('/requirements')}
                className="text-xs font-semibold text-[#1b3f73] underline underline-offset-2 hover:text-[#0f3460] cursor-pointer"
              >
                View all requirements →
              </button>
            }
          />
          <CardBody className="p-0">
            <ul className="divide-y divide-[#e5e7eb]">
              {schoolReqs.map((r) => (
                <li key={r.requirement_id}>
                  <button
                    type="button"
                    onClick={() => onSelectReq(r)}
                    className="w-full text-left p-4 hover:bg-[#f0f4f8] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0f3460] cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-mono text-[11px] text-[#6b7c93] uppercase">
                          {r.requirement_id}
                        </span>
                        <GovBadge value={r.priority_class} type="priority" />
                        <GovBadge value={r.status} />
                      </div>
                      <p className="text-sm font-bold text-[#0f2540] truncate">{r.resource_name}</p>
                      <p className="text-xs text-[#4b6077] mt-0.5">
                        Category: {r.category_name} · Deficit Quantity: {r.gap_qty} units
                      </p>
                    </div>

                    <div className="flex items-center gap-4 flex-shrink-0">
                      <div className="text-right">
                        <p className="text-[11px] text-[#6b7c93] uppercase font-semibold">Priority Score</p>
                        <p className="text-sm font-extrabold text-[#0f3460] tabular-nums">
                          {Number(r.final_score).toFixed(2)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#1b3f73] border border-[#d1d5db] px-2.5 py-1 rounded-sm bg-white hover:bg-[#f8fafc]">
                        Quick view ›
                      </span>
                    </div>
                  </button>
                </li>
              ))}
              {schoolReqs.length === 0 && <li className="p-5 text-sm text-[#6b7c93]">No verified requirements are available for this school yet.</li>}
            </ul>
          </CardBody>
        </GovCard>

        {/* Right 1 Col: Deficit Breakdown by Category */}
        <GovCard>
          <CardHeader
            title="Deficit by subject category"
            subtitle="Laboratory equipment gap ratios across curriculum streams"
          />
          <CardBody>
            <div className="space-y-4">
              {categories.map((c) => (
                <div key={c.name} className="space-y-1">
                  <div className="flex justify-between items-baseline text-xs">
                    <span className="font-medium text-[#0f2540]">{c.name}</span>
                    <span className="font-bold text-[#0f3460] tabular-nums">{c.gap}% deficit</span>
                  </div>
                  <GovProgress
                    value={c.gap}
                    tone={c.gap >= 70 ? 'critical' : c.gap >= 50 ? 'high' : 'secondary'}
                  />
                  <p className="text-[11px] text-[#6b7c93]">{c.note}</p>
                </div>
              ))}
              {categories.length === 0 && <p className="text-sm text-[#6b7c93]">Category breakdown will appear after a verified assessment is available.</p>}
            </div>

            <div className="mt-5 pt-4 border-t border-[#e5e7eb]">
              <button
                type="button"
                onClick={() => navigate('/gap-analysis')}
                className="text-xs font-semibold text-[#1b3f73] hover:text-[#0f3460] underline underline-offset-2 flex items-center gap-1 cursor-pointer"
              >
                <span>Open in-depth gap analysis</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </CardBody>
        </GovCard>
      </div>

      {/* Bottom Row: Recent School Activity + Quick Module Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GovCard>
          <CardHeader
            title="School inspection & submission timeline"
            subtitle="Recent official audits, assessments, and status updates"
          />
          <CardBody>
            <ActivityTimeline items={activity} />
          </CardBody>
        </GovCard>

        <GovCard>
          <CardHeader
            title="Authorized school actions"
            subtitle="Direct links to standard government portal procedures"
          />
          <CardBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  to: '/assessments',
                  title: 'Record Assessment',
                  desc: 'Submit new lab inventory survey',
                  icon: FileText,
                },
                {
                  to: '/requirements',
                  title: 'View Requirements',
                  desc: 'Track open equipment requests',
                  icon: Layers,
                },
                {
                  to: '/gap-analysis',
                  title: 'Gap Analysis',
                  desc: 'Review subject deficit ratios',
                  icon: ShieldAlert,
                },
                {
                  to: '/reports',
                  title: 'School Reports',
                  desc: 'Download certified audit summary',
                  icon: SchoolIcon,
                },
              ].map((m) => {
                const IconComponent = m.icon;
                return (
                  <button
                    key={m.to}
                    type="button"
                    onClick={() => navigate(m.to)}
                    className="p-3 text-left border border-[#d1d5db] rounded-sm hover:border-[#0f3460] hover:bg-[#f0f4f8] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0f3460] cursor-pointer"
                  >
                    <div className="flex items-center gap-2 mb-1 text-[#0f3460]">
                      <IconComponent size={16} />
                      <p className="text-xs font-bold text-[#0f2540]">{m.title}</p>
                    </div>
                    <p className="text-[11px] text-[#6b7c93]">{m.desc}</p>
                  </button>
                );
              })}
            </div>
          </CardBody>
        </GovCard>
      </div>
    </>
  );
}

/* ===========================================================================
   2. NGO DASHBOARD WORKSPACE
   =========================================================================== */
function NgoDashboard({
  requirements,
  activity,
  onSelectReq,
}: {
  requirements: Requirement[];
  activity: ActivityItem[];
  onSelectReq: (r: Requirement) => void;
}) {
  const navigate = useNavigate();
  const openReqs = requirements
    .filter((r) => r.status === 'OPEN')
    .sort((a, b) => b.final_score - a.final_score);
  const topReq = openReqs[0] ?? requirements[0];

  const criticalCount = requirements.filter(
    (r) => r.priority_class === 'CRITICAL' && !['COMPLETED', 'CLOSED'].includes(r.status),
  ).length;
  const highCount = requirements.filter(
    (r) => r.priority_class === 'HIGH' && !['COMPLETED', 'CLOSED'].includes(r.status),
  ).length;
  const myInterventions = requirements.filter((r) =>
    ['ACCEPTED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(r.status),
  );
  const completedCount = requirements.filter((r) =>
    ['COMPLETED', 'CLOSED'].includes(r.status),
  ).length;

  return (
    <>
      <GovPageHeader
        title="Resource Intervention Workspace"
        description="Verified government school science gaps prioritized by mathematical deficit criteria. Accept requirements your organization can fulfill."
        actions={
          <div className="flex items-center gap-2">
            <GovButton variant="secondary" onClick={() => navigate('/reports')}>
              Intervention Reports
            </GovButton>
            <GovButton variant="primary" onClick={() => navigate('/priorities')}>
              Priority Rankings Queue
            </GovButton>
          </div>
        }
      />

      {/* 6 Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        <StatCard
          label="Open to adopt"
          value={openReqs.length}
          note="Unassigned verified gaps"
        />
        <StatCard
          label="Critical urgency"
          value={criticalCount}
          note="Priority score 80+"
        />
        <StatCard
          label="High priority"
          value={highCount}
          note="Priority score 60–79"
        />
        <StatCard
          label="Accepted requirements"
          value={myInterventions.filter((r) => r.status === 'ACCEPTED').length}
          note="Committed for delivery"
        />
        <StatCard
          label="In fulfillment"
          value={
            myInterventions.filter((r) => ['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(r.status))
              .length
          }
          note="Active procurement"
        />
        <StatCard
          label="Completed"
          value={completedCount}
          note="Delivered & verified"
        />
      </div>

      {/* Main Grid: Prioritized Requirements Queue + Deep-Dive 'Why Ranked First' */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        {/* Left 2 Cols: Prioritized Requirements Queue */}
        <GovCard className="xl:col-span-2">
          <CardHeader
            title="Prioritized open requirements"
            subtitle="Select any requirement to review 5-factor breakdown and confirm intervention commitment"
            actions={
              <button
                type="button"
                onClick={() => navigate('/priorities')}
                className="text-xs font-semibold text-[#1b3f73] underline underline-offset-2 hover:text-[#0f3460] cursor-pointer"
              >
                Complete ranking queue →
              </button>
            }
          />
          <CardBody className="p-0">
            <ul className="divide-y divide-[#e5e7eb]">
              {openReqs.slice(0, 5).map((r) => (
                <li key={r.requirement_id}>
                  <button
                    type="button"
                    onClick={() => onSelectReq(r)}
                    className="w-full text-left p-4 hover:bg-[#f0f4f8] transition-colors flex items-center justify-between gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0f3460] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-12 text-center flex-shrink-0">
                        <span className="text-base font-extrabold text-[#0f3460] tabular-nums">
                          {Number(r.final_score).toFixed(1)}
                        </span>
                        <p className="text-[10px] text-[#6b7c93] uppercase font-semibold">Score</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#0f2540] truncate">{r.resource_name}</p>
                        <p className="text-xs text-[#4b6077] truncate mt-0.5">
                          {r.school_name} · {r.district}
                        </p>
                        <p className="text-[11px] text-[#6b7c93] mt-0.5">
                          Category: {r.category_name} · Gap: {r.gap_qty} units ({(r.gap_ratio * 100).toFixed(0)}%)
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <GovBadge value={r.priority_class} type="priority" />
                      <span className="hidden sm:inline">
                        <GovBadge value={r.status} />
                      </span>
                    </div>
                  </button>
                </li>
              ))}
              {openReqs.length === 0 && <li className="p-5 text-sm text-[#6b7c93]">No open requirements are available to adopt.</li>}
            </ul>
          </CardBody>
        </GovCard>

        {/* Right 1 Col: Why this is ranked #1 Feature Card */}
        {topReq && (
          <GovCard className="border-t-4 border-t-[#0f3460]">
            <CardHeader
              title="Why this is ranked #1"
              subtitle="Multivariate allocation algorithm breakdown"
            />
            <CardBody>
              <div className="mb-3">
                <p className="text-sm font-bold text-[#0f2540]">{topReq.resource_name}</p>
                <p className="text-xs text-[#4b6077] mt-0.5">{topReq.school_name}</p>
                <p className="text-[11px] text-[#6b7c93]">{topReq.district}, Karnataka</p>
              </div>

              <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#e5e7eb]">
                <GovBadge value={topReq.priority_class} type="priority" />
                <div className="text-right">
                  <span className="text-xs text-[#6b7c93]">Urgency Score: </span>
                  <span className="text-base font-extrabold text-[#0f2540] tabular-nums">
                    {Number(topReq.final_score).toFixed(2)}
                  </span>
                  <span className="text-xs text-[#6b7c93]">/100</span>
                </div>
              </div>

              {/* 5-Factor Score Breakdown */}
              <PriorityBreakdown factors={topReq.breakdown} />

              <div className="mt-5 pt-3">
                <GovButton
                  variant="primary"
                  className="w-full justify-center"
                  onClick={() => onSelectReq(topReq)}
                >
                  Inspect & Accept Intervention
                </GovButton>
              </div>
            </CardBody>
          </GovCard>
        )}
      </div>

      {/* Bottom Grid: Our Active Interventions + Activity Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GovCard>
          <CardHeader
            title="Our organization's interventions"
            subtitle="Requirements adopted or undergoing delivery by partner trusts"
          />
          <CardBody className="p-0">
            {myInterventions.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#6b7c93] italic">
                No active interventions yet. Adopt a prioritized requirement above to begin delivery tracking.
              </p>
            ) : (
              <ul className="divide-y divide-[#e5e7eb]">
                {myInterventions.map((r) => (
                  <li key={r.requirement_id}>
                    <button
                      type="button"
                      onClick={() => onSelectReq(r)}
                      className="w-full text-left p-3.5 hover:bg-[#f0f4f8] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#0f2540] truncate">{r.resource_name}</p>
                        <p className="text-[11px] text-[#4b6077] truncate mt-0.5">
                          {r.school_name} · Gap: {r.gap_qty} units
                        </p>
                      </div>
                      <GovBadge value={r.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </GovCard>

        <GovCard>
          <CardHeader
            title="Recent intervention activity"
            subtitle="Audit log of commitments, deliveries, and handovers"
          />
          <CardBody>
            <ActivityTimeline items={activity} />
          </CardBody>
        </GovCard>
      </div>
    </>
  );
}

/* ===========================================================================
   3. ADMIN DASHBOARD WORKSPACE
   =========================================================================== */
function AdminDashboard({
  schools,
  requirements,
  activity,
  onSelectReq,
}: {
  schools: School[];
  requirements: Requirement[];
  activity: ActivityItem[];
  onSelectReq: (r: Requirement) => void;
}) {
  const navigate = useNavigate();

  // Fetch real summary data from API
  const summaryQuery = useAsync(() => api.reports.summary());
  const coverageQuery = useAsync(() => api.reports.coverage());
  useLiveRefresh(summaryQuery.reload, coverageQuery.reload);

  const summary = summaryQuery.data;
  const coverage = coverageQuery.data;

  // Calculate status counts from real data
  const statusCounts = summary?.status_funnel || [
    { status: 'OPEN', count: requirements.filter((r) => r.status === 'OPEN').length },
    { status: 'UNDER_REVIEW', count: requirements.filter((r) => r.status === 'UNDER_REVIEW').length },
    { status: 'ACCEPTED', count: requirements.filter((r) => r.status === 'ACCEPTED').length },
    { status: 'IN_PROGRESS', count: requirements.filter((r) => r.status === 'IN_PROGRESS').length },
    { status: 'COMPLETED', count: requirements.filter((r) => r.status === 'COMPLETED').length },
    { status: 'CLOSED', count: requirements.filter((r) => r.status === 'CLOSED').length },
  ];

  // Status labels for display
  const statusLabels: Record<string, string> = {
    'OPEN': 'Open',
    'UNDER_REVIEW': 'Under Review',
    'ACCEPTED': 'Accepted',
    'IN_PROGRESS': 'In Progress',
    'COMPLETED': 'Completed',
    'CLOSED': 'Closed',
    'PARTIALLY_COMPLETED': 'Partially Completed',
    'NOT_FEASIBLE': 'Not Feasible',
    'DISPUTED': 'Disputed'
  };

  const statusChartData = statusCounts.map(s => ({
    name: s.status,
    label: statusLabels[s.status] || s.status,
    count: s.count
  }));

  // School verification pipeline
  const verifiedCount = schools.filter(s => s.verification_status === 'VERIFIED').length;
  const pendingCount = schools.filter(s => s.verification_status === 'PENDING').length;
  const rejectedCount = schools.filter(s => s.verification_status === 'REJECTED').length;

  const openCount = requirements.filter((r) => !['COMPLETED', 'CLOSED'].includes(r.status)).length;
  const criticalCount = requirements.filter(
    (r) => r.priority_class === 'CRITICAL' && !['COMPLETED', 'CLOSED'].includes(r.status),
  ).length;

  return (
    <>
      <GovPageHeader
        title="State Resource Administration Dashboard"
        description="Comprehensive monitoring of science resource allocations, verification workflows, and intervention turnaround across districts."
        actions={
          <div className="flex items-center gap-2">
            <GovButton variant="secondary" onClick={() => navigate('/users')}>
              Manage Users
            </GovButton>
            <GovButton variant="primary" onClick={() => navigate('/reports')}>
              Analytical Reports
            </GovButton>
          </div>
        }
      />

      {/* 5 System KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-5">
        <StatCard
          label="Registered schools"
          value={schools.length}
          note="All schools in system"
        />
        <StatCard
          label="Awaiting verification"
          value={pendingCount}
          note="Pending verification"
        />
        <StatCard
          label="Open resource gaps"
          value={openCount}
          note="State-wide unfulfilled gaps"
        />
        <StatCard
          label="Critical / high deficits"
          value={criticalCount + requirements.filter(r => r.priority_class === 'HIGH' && !['COMPLETED', 'CLOSED'].includes(r.status)).length}
          note="Prioritization score 60+"
        />
        <StatCard
          label="Coverage rate"
          value={coverage ? `${coverage.coverage_percent}%` : 'Loading...'}
          note={coverage ? `${coverage.verified_schools} verified schools` : ''}
        />
      </div>

      {/* 2-Column: Requirement Status Bar Chart + School Verification Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        {/* Status distribution — vertical bar chart */}
        <div className="xl:col-span-2">
          <BarChartCard
            label="Requirement status distribution"
            takeaway={`${openCount} requirements are open or in progress across the state.`}
            data={statusChartData}
            categoryKey="label"
            series={[{ dataKey: 'count', name: 'Requirements', color: CHART_COLORS.primary }]}
            layout="horizontal"
            height={268}
          />
        </div>

        {/* School verification status — donut */}
        <DonutChartCard
          label="Schools by verification status"
          takeaway={`${verifiedCount} of ${schools.length} registered schools have been verified.`}
          data={[
            { name: 'Verified', value: verifiedCount, color: CHART_COLORS.verified },
            { name: 'Pending', value: pendingCount, color: CHART_COLORS.pending },
            { name: 'Rejected', value: rejectedCount, color: CHART_COLORS.rejected },
          ].filter(d => d.value > 0)}
          height={268}
          centerLabel="schools"
          centerValue={schools.length}
        />
      </div>

      {/* 2-Column: Open gaps by priority (horizontal bar) + Assessment pipeline */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        {/* Open gaps by priority — horizontal BarChart (replaces GovProgress bars) */}
        <div className="xl:col-span-2">
          <BarChartCard
            label="Open gaps by priority class"
            data={[
              { label: 'Critical', count: requirements.filter(r => r.priority_class === 'CRITICAL' && !['COMPLETED','CLOSED'].includes(r.status)).length },
              { label: 'High',     count: requirements.filter(r => r.priority_class === 'HIGH'     && !['COMPLETED','CLOSED'].includes(r.status)).length },
              { label: 'Medium',   count: requirements.filter(r => r.priority_class === 'MEDIUM'   && !['COMPLETED','CLOSED'].includes(r.status)).length },
              { label: 'Low',      count: requirements.filter(r => r.priority_class === 'LOW'      && !['COMPLETED','CLOSED'].includes(r.status)).length },
            ]}
            categoryKey="label"
            series={[
              { dataKey: 'count', name: 'Open requirements', color: CHART_COLORS.primary },
            ]}
            layout="vertical"
            height={230}
            yWidth={60}
          />
        </div>

        {/* Assessment verification pipeline */}
        <GovCard>
          <CardHeader
            title="Assessment verification pipeline"
            subtitle="Current review status across schools"
          />
          <CardBody>
            <div className="space-y-3.5">
              <div className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[#0f2540]">Verified</span>
                  <span className="font-bold text-[#0f3460] tabular-nums">{verifiedCount}</span>
                </div>
                <GovProgress value={schools.length ? (verifiedCount / schools.length) * 100 : 0} tone="low" />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[#0f2540]">Pending Verification</span>
                  <span className="font-bold text-[#0f3460] tabular-nums">{pendingCount}</span>
                </div>
                <GovProgress value={schools.length ? (pendingCount / schools.length) * 100 : 0} tone="high" />
              </div>
              {rejectedCount > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between items-baseline text-xs">
                    <span className="font-medium text-[#0f2540]">Rejected / Needs Revision</span>
                    <span className="font-bold text-[#0f3460] tabular-nums">{rejectedCount}</span>
                  </div>
                  <GovProgress value={schools.length ? (rejectedCount / schools.length) * 100 : 0} tone="critical" />
                </div>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-[#e5e7eb]">
              <button
                type="button"
                onClick={() => navigate('/assessments')}
                className="text-xs font-semibold text-[#1b3f73] hover:text-[#0f3460] underline underline-offset-2 flex items-center gap-1 cursor-pointer"
              >
                <span>Review pending assessments</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </CardBody>
        </GovCard>
      </div>

      {/* 2-Column: Administrative Alerts + Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5">
        <GovCard>
          <CardHeader
            title="Administrative alerts"
            subtitle="System notifications requiring state action"
          />
          <CardBody className="space-y-2.5">
            {criticalCount > 0 && <GovAlert tone="warning">{criticalCount} open critical requirements need review.</GovAlert>}
            {pendingCount > 0 && <GovAlert tone="info">{pendingCount} school registrations are awaiting verification.</GovAlert>}
            {criticalCount === 0 && pendingCount === 0 && <p className="text-sm text-[#6b7c93]">No current administrative alerts.</p>}
          </CardBody>
        </GovCard>

        <GovCard>
          <CardHeader
            title="State-wide audit trail"
            subtitle="Recent official verifications and updates"
          />
          <CardBody>
            <ActivityTimeline items={activity} />
          </CardBody>
        </GovCard>
      </div>

      {/* Prioritized Requirements Table */}
      <GovCard>
        <CardHeader
          title="Recent prioritized requirements"
          subtitle="Highest urgency resource gaps requiring intervention across all schools"
          actions={
            <button
              type="button"
              onClick={() => navigate('/priorities')}
              className="text-xs font-semibold text-[#1b3f73] underline underline-offset-2 hover:text-[#0f3460] cursor-pointer"
            >
              View complete rankings →
            </button>
          }
        />
        <GovTable
          rows={requirements.slice(0, 5)}
          rowKey={(r) => r.requirement_id}
          columns={[
            {
              key: 'school_name',
              label: 'School',
              render: (r) => (
                <button
                  type="button"
                  onClick={() => navigate(`/schools/${r.school_id}`)}
                  className="text-left font-medium text-[#1b3f73] underline underline-offset-2 hover:text-[#0f3460] cursor-pointer"
                >
                  {r.school_name}
                </button>
              ),
            },
            { key: 'district', label: 'District' },
            { key: 'resource_name', label: 'Resource' },
            { key: 'gap_qty', label: 'Gap qty' },
            {
              key: 'final_score',
              label: 'Priority Score',
              render: (r) => (
                <span className="tabular-nums font-semibold text-[#0f2540]">
                  {Number(r.final_score).toFixed(2)}
                </span>
              ),
            },
            {
              key: 'priority_class',
              label: 'Priority',
              render: (r) => <GovBadge value={r.priority_class} type="priority" />,
            },
            {
              key: 'status',
              label: 'Status',
              render: (r) => <GovBadge value={r.status} />,
            },
            {
              key: 'action',
              label: 'Action',
              render: (r) => (
                <button
                  type="button"
                  onClick={() => onSelectReq(r)}
                  className="text-xs font-semibold text-[#1b3f73] border border-[#d1d5db] px-2 py-1 rounded-sm hover:bg-[#f0f4f8] cursor-pointer"
                >
                  Quick view
                </button>
              ),
            },
          ]}
          emptyText="No prioritized requirements yet — data will appear once school assessments are verified."
        />
      </GovCard>
    </>
  );
}

/* ===========================================================================
   4. FIELD COORDINATOR DASHBOARD WORKSPACE
   =========================================================================== */
function FieldCoordinatorDashboard({
  schools,
  requirements,
  activity,
  assessments,
  tasks,
  onSelectReq,
}: {
  schools: School[];
  requirements: Requirement[];
  activity: ActivityItem[];
  assessments: Assessment[];
  tasks: Task[];
  onSelectReq: (r: Requirement) => void;
}) {
  const navigate = useNavigate();

  // The schools endpoint is already scoped to this user's assignments.
  const mySchools = schools;
  const schoolIds = new Set(mySchools.map((school) => school.school_id));
  const territoryReqs = requirements.filter((r) => schoolIds.has(r.school_id));
  const openTerritoryReqs = territoryReqs.filter((r) => !['COMPLETED', 'CLOSED'].includes(r.status));
  const criticalTerritory = openTerritoryReqs.filter((r) => r.priority_class === 'CRITICAL');
  const pending = assessments.filter((a) => a.status === 'SUBMITTED');

  return (
    <>
      <GovPageHeader
        title="Field Inspection Workspace"
        description="Assigned schools, resource assessments, and field tasks."
        actions={
          <div className="flex items-center gap-2">
            <GovButton variant="secondary" onClick={() => navigate('/schools')}>
              School Directory
            </GovButton>
            <GovButton variant="primary" onClick={() => navigate('/assessments')}>
              Review Assessments
            </GovButton>
          </div>
        }
      />

      {/* 4 Territory KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        <StatCard
          label="Assigned schools"
          value={mySchools.length}
          note="Schools assigned to your account"
        />
        <StatCard
          label="Submitted assessments"
          value={pending.length}
          note="Awaiting Admin verification"
        />
        <StatCard
          label="Territory open gaps"
          value={openTerritoryReqs.length}
          note="Active equipment deficits"
        />
        <StatCard
          label="Critical urgency deficits"
          value={criticalTerritory.length}
          note="Priority score 80+"
        />
      </div>

      {/* 2-Column: Schools Needing Inspection + Assessment Workload */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        {/* Left 2 Cols: Schools Needing Attention */}
        <GovCard className="xl:col-span-2">
          <CardHeader
          title="Assigned schools"
          subtitle="Assessment coverage for schools assigned to this account"
          />
          <CardBody className="p-0">
            <ul className="divide-y divide-[#e5e7eb]">
              {mySchools.map((s) => {
                const schoolRequirements = territoryReqs.filter((r) => r.school_id === s.school_id);
                const gapScore = schoolRequirements.length
                  ? Math.round(schoolRequirements.reduce((total, r) => total + Number(r.gap_ratio) * 100, 0) / schoolRequirements.length)
                  : null;
                return (
                  <li key={s.school_id} className="p-4 hover:bg-[#f0f4f8] transition-colors">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-bold text-sm text-[#0f2540]">{s.school_name}</span>
                          <GovBadge value={s.verification_status} />
                        </div>
                        <p className="text-xs text-[#4b6077]">
                          UDISE: {s.udise_code} · {s.district}, {s.state} · {s.student_strength_total} students
                        </p>
                      </div>

                      <div className="flex items-center gap-4 flex-shrink-0">
                        <div className="w-32">
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-[#6b7c93]">Deficit</span>
                            <span className="font-bold text-[#0f3460] tabular-nums">{gapScore === null ? 'Not assessed' : `${gapScore}%`}</span>
                          </div>
                          <GovProgress
                            value={gapScore ?? 0}
                            tone={gapScore !== null && gapScore >= 75 ? 'critical' : 'high'}
                          />
                        </div>
                        <GovButton
                          size="sm"
                          variant="secondary"
                          onClick={() => navigate(`/schools/${s.school_id}`)}
                        >
                          View school
                        </GovButton>
                        <GovButton size="sm" variant="primary" onClick={() => navigate(`/assessments/new?school=${encodeURIComponent(s.school_id)}`)}>Record</GovButton>
                      </div>
                    </div>
                  </li>
                );
              })}
              {mySchools.length === 0 && <li className="p-5 text-sm text-[#6b7c93]">No schools are assigned to your account yet.</li>}
            </ul>
          </CardBody>
        </GovCard>

        {/* Right 1 Col: Pending Assessment Workload */}
        <GovCard>
          <CardHeader
          title="Submitted assessments"
          subtitle="Assigned school submissions awaiting Admin verification"
          />
          <CardBody className="space-y-3">
            {pending.length === 0 && <p className="text-sm text-[#6b7c93]">No submitted assessments for assigned schools.</p>}
            {pending.slice(0, 6).map((a) => <button key={a.assessment_id} className="block text-left text-sm text-[#1b3f73] underline" onClick={() => navigate(`/assessments?school=${encodeURIComponent(a.school_id)}`)}>
              {a.school_name} · {String(a.assessment_date).slice(0, 10)}
            </button>)}
            <p className="text-sm">{tasks.filter((t) => !['Completed', 'Cancelled', 'Rejected'].includes(t.task_status)).length} active assigned tasks</p>
            <GovButton size="sm" variant="secondary" onClick={() => navigate('/tasks')}>Open my tasks</GovButton>
            <GovButton size="sm" variant="secondary" className="w-full justify-center" onClick={() => navigate('/assessments')}>Open assessments</GovButton>
          </CardBody>
        </GovCard>
      </div>

      {/* Bottom Grid: Territory Requirements Table + Field Activity Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GovCard>
          <CardHeader
            title="Territory resource requirements"
          subtitle="Verified science equipment gaps for assigned schools"
            actions={
              <button
                type="button"
                onClick={() => navigate('/requirements')}
                className="text-xs font-semibold text-[#1b3f73] underline underline-offset-2 hover:text-[#0f3460] cursor-pointer"
              >
                View all →
              </button>
            }
          />
          <CardBody className="p-0">
            <ul className="divide-y divide-[#e5e7eb]">
              {territoryReqs.slice(0, 4).map((r) => (
                <li key={r.requirement_id}>
                  <button
                    type="button"
                    onClick={() => onSelectReq(r)}
                    className="w-full text-left p-3.5 hover:bg-[#f0f4f8] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#0f2540] truncate">{r.resource_name}</p>
                      <p className="text-[11px] text-[#4b6077] truncate mt-0.5">
                        {r.school_name} · Gap: {r.gap_qty} units
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <GovBadge value={r.priority_class} type="priority" />
                      <span className="text-xs font-extrabold text-[#0f3460] tabular-nums">
                        {Number(r.final_score).toFixed(1)}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
              {territoryReqs.length === 0 && <li className="p-5 text-sm text-[#6b7c93]">No verified resource requirements are available for assigned schools.</li>}
            </ul>
          </CardBody>
        </GovCard>

        <GovCard>
          <CardHeader
            title="Recent field inspection log"
            subtitle="Recorded assessment and assigned task updates"
          />
          <CardBody>
            <ActivityTimeline items={activity} />
          </CardBody>
        </GovCard>
      </div>
    </>
  );
}
