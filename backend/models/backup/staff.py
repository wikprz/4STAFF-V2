from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

DATE_RE = r"^\d{4}-\d{2}-\d{2}$"
# Original codes: 11111 work, 00000 day off, <HHMM not before, >HHMM not after, $HHMMHHMM working period.
TYPE_CODE_RE = r"^(11111|00000|[<>]([01]\d|2[0-3])[0-5]\d|\$([01]\d|2[0-3])[0-5]\d([01]\d|2[0-3])[0-5]\d)$"


class GirConnectIn(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    pin: str = Field(min_length=1, max_length=64)


class GirStatus(BaseModel):
    connected: bool
    demo: bool = False
    email: str = ""
    employee_id: Optional[int] = None
    employee_name: str = ""
    connected_at: str = ""
    today: str
    imported_identities: int = 0  # Firebase identities claimed on this connect


class ScheduleDiff(BaseModel):
    type: Literal["added", "removed", "changed"]
    date: str
    text: str


class GirData(BaseModel):
    shift_days: list[dict[str, Any]]
    attendance: list[dict[str, Any]]
    employee_name: str
    fetched_at: str
    schedule_diffs: list[ScheduleDiff] = Field(default_factory=list)  # undismissed changes since the previous sync
    diffs_detected_at: str = ""


class ShiftRequestsIn(BaseModel):
    dates: list[str] = Field(min_length=1, max_length=62)
    type_code: str = Field(pattern=TYPE_CODE_RE)
    reason: str = Field(default="", max_length=300)
    client_key: str = Field(min_length=8, max_length=64)


class DateResult(BaseModel):
    date: str
    ok: bool
    error: str = ""


class ShiftRequestsOut(BaseModel):
    results: list[DateResult]
    ok_count: int
    error_count: int


class Settings(BaseModel):
    hourly_rate: float = Field(default=31.40, ge=0, le=1000)
    bonuses: dict[str, dict[str, float]] = Field(default_factory=dict)  # "YYYY-MM" -> {bonusZl, groszki}
    medicover_active: bool = False
    medicover_pkg: Literal["gofit", "fitmore"] = "gofit"
    features: dict[str, bool] = Field(default_factory=dict)
    accent_color: str = Field(default="#8B2CF5", pattern=r"^#[0-9A-Fa-f]{6}$")
    bg_tint_hue: int = Field(default=270, ge=0, le=360)
    bg_tint_strength: int = Field(default=0, ge=0, le=35)
    push_shift_reminder: bool = True
    push_reminder_minutes: int = Field(default=60, ge=5, le=720)
    push_schedule_diff: bool = True
    push_chat_messages: bool = True


class ShareProfile(BaseModel):
    enabled: bool = False
    share_pay: bool = False
    share_hours: bool = True
    code: str = ""
    last_sync: str = ""


class ShareUpdate(BaseModel):
    enabled: bool
    share_pay: bool
    share_hours: bool


class FriendAdd(BaseModel):
    code: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9-]+$")


class Friend(BaseModel):
    code: str
    name: str
    full_name: str = ""  # best-known "Imię Nazwisko" (for "Razem z Jagoda S.")
    employee_id: int | None = None  # GIR Id of the owner → their job shows in my "Kto pracuje"
    available: bool
    share_pay: bool = False
    share_hours: bool = True
    hourly_rate: Optional[float] = None
    updated_at: str = ""
    shift_days: list[dict[str, Any]] = Field(default_factory=list)
    attendance: list[dict[str, Any]] = Field(default_factory=list)


class ChatIn(BaseModel):
    channel: Literal["team", "friends"]
    text: str = Field(min_length=1, max_length=300)


class ChatMessage(BaseModel):
    id: str
    channel: str
    sender_uid: str
    sender_name: str
    sender_code: str = ""
    text: str
    created_at: str
    mine: bool = False


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=4, max_length=100)


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000, pattern=r"^https://")
    keys: PushKeys


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)


class PushConfig(BaseModel):
    public_key: str
    devices: int  # devices of this 4Staff account receiving pushes while the app is closed


class PushTestOut(BaseModel):
    sent: int


MOOD_IDS = Literal["chill", "good", "neutral", "hard", "death", "burnout"]


class ShiftNoteIn(BaseModel):
    mood: Optional[MOOD_IDS] = None
    text: str = Field(default="", max_length=280)
    tags: list[str] = Field(default_factory=list, max_length=12)
    bingo: list[int] = Field(default_factory=list, max_length=49)


class ShiftNote(ShiftNoteIn):
    date: str
    updated_at: str


HHMM_RE = r"^([01]\d|2[0-3]):[0-5]\d$"


class LiveOverrideIn(BaseModel):
    """Live-card correction of one GIR shift (original liveShiftOverrides): changed hours or "Nie idę"."""
    absent: bool = False
    start_time: str = Field(pattern=HHMM_RE)
    end_time: str = Field(pattern=HHMM_RE)


class LiveOverride(LiveOverrideIn):
    date: str


class ManualShiftIn(BaseModel):
    """Shift added by hand to the live card (original manualShifts, "+ Dodaj do kafelka")."""
    start_time: str = Field(pattern=HHMM_RE)
    end_time: str = Field(pattern=HHMM_RE)
    label: str = Field(default="ZASTĘPSTWO", max_length=24)


class ManualShift(ManualShiftIn):
    date: str


class LiveState(BaseModel):
    overrides: list[LiveOverride]
    manual: list[ManualShift]


class Favorites(BaseModel):
    ids: list[int]  # GIR colleague Ids marked ★ (original favoriteColleagueIds)


CHOOSABLE_JOBS = Literal["1 MGR", "3 RUN", "7 SER"]


class ColleagueJobIn(BaseModel):
    """Manual job pick for colleagues whose job varies (Sandra Proń, Monika Jędryka); null clears it."""
    job: CHOOSABLE_JOBS | None = None


class ColleagueJobs(BaseModel):
    day: str
    jobs: dict[str, str]  # colleague Id (as string) → job, e.g. {"2287": "3 RUN"}
