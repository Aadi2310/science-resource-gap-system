import { api } from '../api/client';
import type { Assessment, Requirement, School, Task } from '../types';
import type { ActivityItem } from '../components/GovUI';

/** Fetch every page so chart totals describe the full visible result set. */
export async function loadRequirements(schoolId?: string, filters: { priority_class?: string; status?: string } = {}): Promise<Requirement[]> {
  const first = await api.requirements.list({ page: 1, page_size: 100, school_id: schoolId, ...filters });
  const pages = Math.ceil(first.total_count / first.page_size);
  const rows = [...first.data];
  for (let start = 2; start <= pages; start += 5) {
    const batch = await Promise.all(Array.from({ length: Math.min(5, pages - start + 1) }, (_, i) =>
      api.requirements.list({ page: start + i, page_size: 100, school_id: schoolId, ...filters })));
    rows.push(...batch.flatMap((page) => page.data));
  }
  return rows;
}

export async function loadSchools(): Promise<School[]> {
  const first = await api.schools.list({ page: 1, page_size: 100 });
  const pages = Math.ceil(first.total_count / first.page_size);
  const rows = [...first.data];
  for (let start = 2; start <= pages; start += 5) {
    const batch = await Promise.all(Array.from({ length: Math.min(5, pages - start + 1) }, (_, i) =>
      api.schools.list({ page: start + i, page_size: 100 })));
    rows.push(...batch.flatMap((page) => page.data));
  }
  return rows;
}

/** Assessment snapshots for the schools returned by the current directory. */
export async function loadSchoolAssessments(schools: School[]): Promise<Assessment[]> {
  const results: Assessment[] = [];
  for (let start = 0; start < schools.length; start += 4) {
    const batch = await Promise.all(schools.slice(start, start + 4).map(async (school) => {
      const first = await api.assessments.list(school.school_id);
      const rows = [...first.data];
      for (let page = 2; page <= Math.ceil(first.total_count / first.page_size); page++) {
        rows.push(...(await api.assessments.list(school.school_id, page)).data);
      }
      return rows.map((row) => ({ ...row, school_name: school.school_name, district: school.district }));
    }));
    results.push(...batch.flat());
  }
  return results.sort((a, b) => b.assessment_date.localeCompare(a.assessment_date));
}

export async function loadCoordinatorTasks(): Promise<Task[]> {
  const first = await api.tasks.coordinatorList({ page: 1, page_size: 100 });
  const rows = [...first.data];
  for (let page = 2; page <= Math.ceil(first.total_count / first.page_size); page++) {
    rows.push(...(await api.tasks.coordinatorList({ page, page_size: 100 })).data);
  }
  return rows;
}

type Intervention = { intervention_id: string; created_at: string; action_description: string; status_at_entry?: string };

/** Load recorded interventions for the most recently created visible requirements. */
export async function loadActivity(requirements: Requirement[]): Promise<ActivityItem[]> {
  const recent = [...requirements].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')).slice(0, 8);
  const details = await Promise.allSettled(recent.map(async (row) => {
    const detail = await api.requirements.detail(row.requirement_id) as Requirement & { interventions?: Intervention[] | null };
    return (detail.interventions ?? []).map((event): ActivityItem => ({
      id: event.intervention_id,
      at: event.created_at,
      actor: row.school_name,
      text: `${row.resource_name}: ${event.action_description}${event.status_at_entry ? ` (${event.status_at_entry})` : ''}`,
      kind: 'info',
    }));
  }));
  const events = details.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const created = recent.filter((row) => row.created_at).map((row): ActivityItem => ({
    id: `requirement-${row.requirement_id}`, at: row.created_at!, actor: row.school_name,
    text: `Requirement recorded for ${row.resource_name}`, kind: 'info',
  }));
  return [...events, ...created].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
}

export async function loadAssessmentActivity(schoolId?: string): Promise<ActivityItem[]> {
  if (!schoolId) return [];
  const history = await api.reports.schoolHistory(schoolId) as {
    school?: { school_name: string };
    assessments?: Array<{ assessment_id: string; assessment_date: string; created_at?: string; verified_at?: string; status: string }>;
  };
  return (history.assessments ?? []).map((a): ActivityItem => ({
    id: a.assessment_id, at: a.verified_at ?? a.created_at ?? a.assessment_date,
    actor: history.school?.school_name ?? 'School',
    text: `Assessment ${a.assessment_id.slice(0, 8)} · ${a.status}`,
    kind: a.status === 'VERIFIED' ? 'success' : 'info',
  })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
}

/** Administrative activity for assessment and requirement records. */
export async function loadRecordAudit(): Promise<ActivityItem[]> {
  const page = await api.admin.auditActivity();
  return page.data.filter((row) => ['Assessment', 'Requirement', 'School'].includes(row.entity_type))
    .slice(0, 8).map((row) => ({
      id: row.log_id, at: row.performed_at, actor: row.entity_type,
      text: `${row.action.replace(/_/g, ' ')} · ${row.entity_id.slice(0, 8)}`, kind: 'info',
    }));
}
