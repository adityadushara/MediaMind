export type AutomationKind = "news_briefing" | "topic_alert";
export type AutomationFrequency = "daily" | "weekly";
export type AutomationRunStatus = "succeeded" | "failed" | "skipped";

export type AutomationSchedule = {
  freq: AutomationFrequency;
  /** 24-hour `HH:MM` in the rule's timezone. */
  time: string;
  /** Monday = 0 … Sunday = 6; `null` for daily rules. */
  weekdays: number[] | null;
};

export type AutomationParams = {
  q: string | null;
  topic: string | null;
  region: string | null;
};

export type AutomationRun = {
  id: string;
  scheduled_for: string;
  status: AutomationRunStatus;
  detail: string | null;
  started_at: string | null;
  finished_at: string | null;
};

export type AutomationRule = {
  id: string;
  kind: AutomationKind;
  schedule: AutomationSchedule;
  timezone: string;
  params: AutomationParams;
  enabled: boolean;
  created_at: string;
  next_run_at: string | null;
  last_run: AutomationRun | null;
};

export type AutomationRulePage = {
  items: AutomationRule[];
  total: number;
  page: number;
};

export type AutomationRunPage = {
  items: AutomationRun[];
  total: number;
  page: number;
};

export type AutomationRuleCreate = {
  kind: AutomationKind;
  schedule: AutomationSchedule;
  timezone: string;
  params: AutomationParams;
  enabled?: boolean;
};

export type AutomationRuleUpdate = Partial<
  Pick<AutomationRule, "schedule" | "timezone" | "params" | "enabled">
>;

export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  kind: string;
  created_at: string;
  /** The backend may report read state as a timestamp or a flag; either is honoured. */
  read_at?: string | null;
  read?: boolean;
};

export type NotificationPage = {
  items: NotificationItem[];
  total: number;
  page: number;
  unread_count: number;
};

export type NotificationPreferences = {
  briefings: boolean;
  topic_alerts: boolean;
};

export type SettingsPreferences = {
  notifications: NotificationPreferences;
};

export type SettingsResponse = {
  preferences: SettingsPreferences;
};
