import type { CommitmentState, CommitmentType, CommitmentWorkload } from '../operations/types.js';

export const COMMITMENT_TYPE_LABELS: Record<CommitmentType, string> = {
  university_course: 'University course',
  course: 'Course',
  certification: 'Certification',
  reading: 'Reading',
  video: 'Video',
  practice: 'Practice',
  project: 'Project',
};

export const COMMITMENT_STATE_LABELS: Record<CommitmentState, string> = {
  planned: 'Planned',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  dropped: 'Dropped',
};

export const COMMITMENT_WORKLOAD_LABELS: Record<CommitmentWorkload, string> = {
  light: 'Light',
  medium: 'Medium',
  heavy: 'Heavy',
};

/** One display name for a resource wherever a title or URL may be missing. */
export function resourceLabel(resource: { title: string | null; url?: string | null }): string {
  return resource.title ?? resource.url ?? 'Untitled resource';
}
