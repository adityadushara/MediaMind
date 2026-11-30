from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool, StringConstraints


def with_utc(value: object) -> object:
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


DateUTC = Annotated[AwareDatetime, BeforeValidator(with_utc)]
SearchText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]
FilterText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)]


class NewsFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")

    q: SearchText | None = None
    topic: FilterText | None = None
    region: FilterText | None = None


class NewsSaved(BaseModel):
    model_config = ConfigDict(extra="forbid")

    saved: StrictBool


class NewsArticleResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    url: str
    source: str
    topic: str
    region: str
    published_at: DateUTC | None
    saved: bool


class NewsSourceStatus(BaseModel):
    source: str
    topic: str
    region: str
    state: Literal["not_fetched", "fresh", "stale", "failed"]
    checked_at: DateUTC | None


class NewsRefreshResult(BaseModel):
    sources: list[NewsSourceStatus]


class NewsArticlesResult(NewsRefreshResult):
    items: list[NewsArticleResult]
    total: int
    page: int


class NewsBriefingInfo(NewsFilters):
    model_config = ConfigDict(from_attributes=True)

    id: str
    created_at: DateUTC


class NewsBriefingDetail(NewsBriefingInfo):
    articles: list[NewsArticleResult] = Field(min_length=1, max_length=5)


class NewsBriefingsResult(BaseModel):
    items: list[NewsBriefingInfo]
    total: int
    page: int
