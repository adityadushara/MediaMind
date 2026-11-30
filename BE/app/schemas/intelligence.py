from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator


IntelligenceMode = Literal["ask", "summary", "compare"]


class IntelligenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    mode: IntelligenceMode
    question: str | None = Field(default=None, min_length=1, max_length=500)
    item_ids: list[UUID] = Field(default_factory=list, max_length=4)
    use_gemini: StrictBool = False

    @model_validator(mode="after")
    def validate_selection(self) -> Self:
        count = len(self.item_ids)
        if count != len(set(self.item_ids)):
            raise ValueError("Choose distinct library items")
        if self.mode == "ask" and (self.question is None or count):
            raise ValueError("Ask requires a question and no selected items")
        if self.mode == "summary" and (count != 1 or self.question is not None):
            raise ValueError("Summary requires exactly one selected item")
        if self.mode == "compare" and (not 2 <= count <= 4 or self.question is not None):
            raise ValueError("Compare requires two to four selected items")
        return self


class IntelligenceCitation(BaseModel):
    item_id: str
    title: str
    creator: str | None
    content_type: str


class IntelligencePoint(BaseModel):
    text: str
    item_ids: list[str]


class IntelligenceResponse(BaseModel):
    mode: IntelligenceMode
    status: Literal["answered", "insufficient_evidence"]
    method: Literal["library", "gemini"]
    points: list[IntelligencePoint] = Field(default_factory=list)
    citations: list[IntelligenceCitation] = Field(default_factory=list)
    limitations: str
    duration_ms: int
    prompt_version: str | None = None
    model_name: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
