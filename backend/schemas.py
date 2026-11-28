"""Pydantic schemas: LLM output contracts (PRD section 7) and API payloads."""
from typing import Literal

from pydantic import BaseModel, Field


# ---- LLM Task 1: obligation extraction ----
class ExtractedObligation(BaseModel):
    summary: str
    action: str
    responsible_function: str
    deadline: str | None = None
    clause_id: str = Field(min_length=1)
    page: int = Field(ge=1)
    source_quote: str = Field(min_length=1)
    llm_confidence: float = Field(ge=0, le=1)


class ExtractionResult(BaseModel):
    obligations: list[ExtractedObligation] = []


# ---- LLM Task 2: mapping confirmation ----
class MappingChoice(BaseModel):
    best_control_id: int | None = None  # None means "none of the candidates"
    reason: str = ""


# ---- LLM Task 3: gap analysis ----
class GapResult(BaseModel):
    coverage: Literal["covered", "partial", "gap"]
    severity: Literal["high", "medium", "low"]
    reason: str


# ---- LLM Task 4: action drafting ----
class ActionDraft(BaseModel):
    title: str
    owner: str
    draft_update: str


# ---- Batched LLM tasks 2+3: map to a control and analyse the gap, several obligations per call ----
class MapGapItem(BaseModel):
    obligation_id: int
    best_control_id: int | None = None  # None means none of the candidates fit
    coverage: Literal["covered", "partial", "gap"]
    severity: Literal["high", "medium", "low"]
    reason: str


class MapGapBatch(BaseModel):
    results: list[MapGapItem] = []


# ---- Amendment diff: what a changed clause means ----
class ChangeNote(BaseModel):
    obligation_id: int  # the NEW version's obligation id
    impact: Literal["stricter", "relaxed", "neutral"]
    description: str


class ChangeNoteBatch(BaseModel):
    notes: list[ChangeNote] = []


class DiffApply(BaseModel):
    old_id: int
    new_id: int
    carry_forward: bool = True


# ---- Plain-language circular summary ----
class SummaryPoint(BaseModel):
    text: str
    clauses: list[str] = []


class SummaryResult(BaseModel):
    points: list[SummaryPoint] = []


# ---- Anchored severity rating ----
class SeverityRating(BaseModel):
    obligation_id: int
    severity: Literal["high", "medium", "low"]


class SeverityBatch(BaseModel):
    ratings: list[SeverityRating] = []


# ---- Batched LLM task 4: action drafting ----
class ActionItem(BaseModel):
    obligation_id: int
    title: str
    owner: str
    draft_update: str


class ActionBatch(BaseModel):
    actions: list[ActionItem] = []


# ---- API ----
class ObligationPatch(BaseModel):
    decision: Literal["approve", "edit", "reject"]
    summary: str | None = None
    action: str | None = None
    responsible_function: str | None = None
    deadline: str | None = None
    reason: str | None = None
    # Mapping overrides (decision "edit" only). An explicit null control_id means "no control".
    control_id: int | None = None
    coverage: Literal["covered", "partial", "gap"] | None = None
    severity: Literal["high", "medium", "low"] | None = None


class ActionPatch(BaseModel):
    state: Literal["open", "in_progress", "done"] | None = None
    notes: str | None = Field(default=None, max_length=2000)


class PolicyIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    section: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=20000)


class PolicyPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    section: str | None = Field(default=None, min_length=1, max_length=100)
    text: str | None = Field(default=None, min_length=1, max_length=20000)


class ControlIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=4000)
    owner: str = Field(min_length=1, max_length=100)
    system: str = Field(default="", max_length=100)
    policy_id: int | None = None


class ControlPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, min_length=1, max_length=4000)
    owner: str | None = Field(default=None, min_length=1, max_length=100)
    system: str | None = Field(default=None, max_length=100)
    policy_id: int | None = None  # an explicit null removes the policy link


class BulkReview(BaseModel):
    circular_id: int | None = None
    min_confidence: float | None = Field(default=None, ge=0, le=1)  # can only raise the server floor
    confirm: bool = False  # false = preview only, nothing is written
    expected_count: int | None = None  # from the preview; the call fails if the eligible set has changed


class RegisterBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=200)
    password: str = Field(min_length=8, max_length=200)
    role: str | None = None  # honoured only in demo mode


class LoginBody(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


# ---- Policy chatbot (FR12) ----
class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class PolicyChatBody(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=40)
    policy: str | None = Field(default=None, max_length=200)  # restrict retrieval to one policy title


class PolicyAnswer(BaseModel):
    """LLM output contract: an answer built only from the numbered passages, or supported=false."""
    supported: bool
    answer: str = ""
    cited_ids: list[int] = []


# ---- DPDP scanner (FR13) ----
class DpdpScanBody(BaseModel):
    tables: list[str] | None = Field(default=None, max_length=50)  # limit the scan to these tables
