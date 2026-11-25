import { GOAL_COMPONENT_MAX, GOAL_TITLE_MAX } from '../../operations/limits.js';
import type { GoalFields } from '../../operations/types.js';

/** The six goal fields in display order: the title, then the five SMART components. */
export const GOAL_FIELDS: ReadonlyArray<{ key: keyof GoalFields; label: string; max: number }> = [
  { key: 'title', label: 'Title', max: GOAL_TITLE_MAX },
  { key: 'specific', label: 'Specific outcome', max: GOAL_COMPONENT_MAX },
  { key: 'measurable', label: 'Measurable success', max: GOAL_COMPONENT_MAX },
  { key: 'achievable', label: 'Achievable scope', max: GOAL_COMPONENT_MAX },
  { key: 'relevant', label: 'Relevance', max: GOAL_COMPONENT_MAX },
  { key: 'target_timeframe', label: 'Target timeframe', max: GOAL_COMPONENT_MAX },
];
