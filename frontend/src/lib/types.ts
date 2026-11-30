// Hand-written mirrors of backend/models/staff.py + raw GIR Staff shapes (passed through unchanged).

export interface GirShift {
  Id: number;
  StartDate: string;
  EndDate: string;
  UnitDescription?: string;
  JobAbbr?: string;
  JobDescription?: string;
  JobColor?: string;
}
export interface GirShiftDay {
  BusinessDate: string;
  Shifts: GirShift[];
}
export interface GirAttendance {
  EntryDate: string;
  ExitDate: string;
  BusinessDate: string;
  UnitName?: string;
  ComputableTime?: number;
  NetComputableTime: number;
  Breaks?: { TotalTime: number }[];
}
export interface GirShiftRequest {
  EmployeeId: number;
  BusinessDate: string;
  TypeOfRequest: string;
  ShiftRequestDate: string;
  ReasonRequest: string;
  State: number;
  IsScheduledShifts: boolean;
  IsNew: boolean;
}
export interface GirColleague {
  Id: number;
  Name?: string;
  Surname?: string;
  ShiftStart?: string;
  ShiftEnd?: string;
  JobAbbr?: string;
  JobColor?: string;
  Image?: string | null; // GIR profile photo (URL or base64)
  Hidden?: boolean; // GIR hides the name → "Ukryty"
  Alias?: boolean; // name filled from the original EMPLOYEE_ALIASES
}

export interface GirConnectIn { email: string; pin: string }
export interface GirStatus {
  connected: boolean;
  demo: boolean;
  email: string;
  employee_id: number | null;
  employee_name: string;
  connected_at: string;
  today: string;
  imported_identities: number;
}
export interface ScheduleDiff { type: "added" | "removed" | "changed"; date: string; text: string }
export interface GirData {
  shift_days: GirShiftDay[];
  attendance: GirAttendance[];
  employee_name: string;
  fetched_at: string;
  schedule_diffs: ScheduleDiff[];
  diffs_detected_at: string;
}
export interface ShiftRequestsIn { dates: string[]; type_code: string; reason: string; client_key: string }
export interface DateResult { date: string; ok: boolean; error: string }
export interface ShiftRequestsOut { results: DateResult[]; ok_count: number; error_count: number }

export interface Settings {
  hourly_rate: number;
  bonuses: Record<string, { bonusZl?: number; groszki?: number }>;
  medicover_active: boolean;
  medicover_pkg: "gofit" | "fitmore";
  features: Record<string, boolean>;
  accent_color: string;
  bg_tint_hue: number;
  bg_tint_strength: number;
  push_shift_reminder: boolean;
  push_reminder_minutes: number;
  push_schedule_diff: boolean;
  push_chat_messages: boolean;
  push_dispo_reminder: boolean;
}
export interface ShareProfile { enabled: boolean; share_pay: boolean; share_hours: boolean; share_notes: boolean; code: string; last_sync: string }
export interface ShareUpdate { enabled: boolean; share_pay: boolean; share_hours: boolean; share_notes: boolean }
export interface FriendAdd { code: string }
export interface Friend {
  code: string;
  name: string;
  full_name: string;
  employee_id: number | null;
  available: boolean;
  share_pay: boolean;
  share_hours: boolean;
  share_notes: boolean;
  hourly_rate: number | null;
  updated_at: string;
  shift_days: GirShiftDay[];
  attendance: GirAttendance[];
  notes: ShiftNote[];
}
export interface ChatIn { channel: "team" | "friends"; text: string }
export interface ChatMessage {
  id: string;
  channel: string;
  sender_uid: string;
  sender_name: string;
  sender_code: string;
  text: string;
  created_at: string;
  mine: boolean;
}

export type MoodId = "chill" | "good" | "neutral" | "hard" | "death" | "burnout";
export interface ShiftNoteIn { mood: MoodId | null; text: string; tags: string[]; bingo: number[] }
export interface ShiftNote extends ShiftNoteIn { date: string; updated_at: string }

export interface PushKeys { p256dh: string; auth: string }
export interface PushSubscriptionIn { endpoint: string; keys: PushKeys }
export interface PushUnsubscribeIn { endpoint: string }
export interface PushConfig { public_key: string; devices: number }
export interface PushTestOut { sent: number }

export interface LiveOverrideIn { absent: boolean; start_time: string; end_time: string }
export interface LiveOverride extends LiveOverrideIn { date: string }
export interface ManualShiftIn { start_time: string; end_time: string; label: string }
export interface ManualShift extends ManualShiftIn { date: string }
export interface LiveState { overrides: LiveOverride[]; manual: ManualShift[] }

export interface Favorites { ids: number[] }

export type ChoosableJob = "1 MGR" | "3 RUN" | "7 SER";
export interface ColleagueJobIn { job: ChoosableJob | null }
export interface ColleagueJobs { day: string; jobs: Record<string, string> }
