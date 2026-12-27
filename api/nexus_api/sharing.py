"""What a share reaches. This is the only place that decides it.

A share is one thing of a project and what is under it, only to read:

- a project: its models, evaluations, comparisons and maps, also the ones made later
- a model: its versions, training runs and evaluations
- an evaluation: its report
- a comparison: the evaluations it had when it was shared
- a map: that map with one model, in every month and version

The endpoints of projects never open for a share. A share has its own (``routers/shared.py``),
which ask here for each thing. So an endpoint that is added to a project shows nothing through a
share until someone writes it there too.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from nexus_api.clock import now
from nexus_api.config import get_settings
from nexus_api.deps import Db, bearer_token, current_account, fail
from nexus_api.models import (
    Account,
    Evaluation,
    Model,
    Project,
    ProjectMember,
    ProjectTool,
    SavedComparison,
    Share,
    SharePerson,
)
from nexus_api.routers.evaluations import find_evaluation
from nexus_api.routers.registry import find_model

# The maps that ask for more than the numbers of the states and of the saved areas.
WITH_TOWNS = ("street_map",)
WITH_HEXAGONS = ("street_map", "column_map")


def outside() -> HTTPException:
    """The same answer for what does not exist, so that nothing can be learnt by trying."""
    return fail(status.HTTP_404_NOT_FOUND, "not-shared", "This is not part of what was shared.")


def _gone() -> HTTPException:
    return fail(status.HTTP_404_NOT_FOUND, "share-ended", "This is no longer shared.")


def thing_of(db: Session, share: Share):
    """The project, model, evaluation, comparison or map; None when it was removed."""
    match share.kind:
        case "project":
            return db.get(Project, share.project_id)
        case "model":
            return db.get(Model, share.model_id)
        case "evaluation":
            return db.get(Evaluation, share.evaluation_id)
        case "comparison":
            return db.get(SavedComparison, share.comparison_id)
        case _:
            has_model = db.get(Model, share.model_id) is not None
            return db.get(ProjectTool, share.tool_id) if has_model else None


def name_of(db: Session, share: Share) -> str:
    """A comparison keeps the name it had when it was shared, as it keeps its evaluations."""
    return share.name or thing_of(db, share).name


def is_an_id(number: int) -> bool:
    """Whether the database could have it: Postgres fails when it looks for a larger number."""
    return 0 < number < 2**31


def about(db: Session, share: Share) -> str:
    """A few words that tell it apart from others with the same name."""
    if share.kind == "evaluation":
        evaluation = db.get(Evaluation, share.evaluation_id)
        version = evaluation.model_version
        return evaluation.model.name + (f", version {version.version}" if version else "")
    if share.kind == "comparison":
        return f"{len(share.settings['evaluations'])} evaluations"
    return db.get(Model, share.model_id).name if share.kind == "map" else ""


@dataclass(frozen=True)
class Reach:
    """A share that this visitor can open, and each thing that can be seen through it."""

    db: Session
    share: Share
    visitor: Account | None

    @property
    def project(self) -> Project:
        return self.share.project

    def whole_project(self) -> Project:
        if self.share.kind != "project":
            raise outside()
        return self.project

    def model(self, key: str) -> Model:
        """A model with its versions and evaluations."""
        if self.share.kind == "project":
            return find_model(self.db, self.project, key)
        if self.share.kind == "model":
            return self._own_model(key)
        raise outside()

    def compared(self, key: str) -> tuple[Model, list[Evaluation] | None]:
        """A model that is being compared, and which of its evaluations count: None for all."""
        if self.share.kind != "comparison":
            return self.model(key), None
        found = [self.db.get(Evaluation, i) for i in self.share.settings["evaluations"]]
        mine = [e for e in found if e is not None and e.model.key == key]
        if not mine:
            raise outside()
        return mine[0].model, mine

    def report(self, evaluation_id: int) -> Evaluation:
        share = self.share
        if not is_an_id(evaluation_id):
            raise outside()
        if share.kind == "project":
            return find_evaluation(self.db, self.project, evaluation_id)
        found = self.db.get(Evaluation, evaluation_id)
        if found is not None and found.project_id == share.project_id:
            match share.kind:
                case "model" if found.model_id == share.model_id:
                    return found
                case "evaluation" if found.id == share.evaluation_id:
                    return found
                case "comparison" if found.id in share.settings["evaluations"]:
                    return found
        raise outside()

    def comparison(self, comparison_id: int) -> SavedComparison:
        """A saved comparison. When only it is shared, use the settings of the share."""
        share = self.share
        if not is_an_id(comparison_id):
            raise outside()
        found = self.db.get(SavedComparison, comparison_id)
        if found is not None and found.project_id == share.project_id:
            if share.kind == "project" or found.id == share.comparison_id:
                return found
        raise outside()

    def maps(self) -> list[ProjectTool]:
        query = select(ProjectTool).where(ProjectTool.project_id == self.share.project_id)
        if self.share.kind == "map":
            query = query.where(ProjectTool.id == self.share.tool_id)
        elif self.share.kind != "project":
            raise outside()
        return list(self.db.scalars(query.order_by(ProjectTool.id)))

    def map(self, tool_id: int) -> ProjectTool:
        found = next((tool for tool in self.maps() if tool.id == tool_id), None)
        if found is None:
            raise outside()
        return found

    def mapped_models(self) -> list[Model]:
        """The models that a map can show."""
        if self.share.kind == "map":
            return [self.db.get(Model, self.share.model_id)]
        project = self.whole_project()
        query = select(Model).where(Model.project_id == project.id)
        return list(self.db.scalars(query.order_by(Model.name)))

    def mapped_model(self, key: str) -> Model:
        found = next((model for model in self.mapped_models() if model.key == key), None)
        if found is None:
            raise outside()
        return found

    def mapped(self, evaluation_id: int, kinds: tuple[str, ...] | None = None) -> Evaluation:
        """An evaluation to draw on a map; its report is not part of a shared map. ``kinds`` are
        the kinds of map that need what is asked."""
        if not is_an_id(evaluation_id):
            raise outside()
        if self.share.kind == "project":
            return find_evaluation(self.db, self.project, evaluation_id)
        [model] = self.mapped_models()
        found = self.db.get(Evaluation, evaluation_id)
        if found is None or found.model_id != model.id:
            raise outside()
        if kinds is not None and self.maps()[0].kind not in kinds:
            raise outside()
        return found

    def _own_model(self, key: str) -> Model:
        found = self.db.get(Model, self.share.model_id)
        if found.key != key:
            raise outside()
        return found


def visitor(db: Db, authorization: Annotated[str | None, Header()] = None) -> Account | None:
    """Who is asking, when they are logged in. A link can be opened without an account."""
    try:
        return current_account(db, bearer_token(authorization))
    except HTTPException:
        return None


def opened(
    db: Db,
    who: Annotated[Account | None, Depends(visitor)],
    x_nexus_link: Annotated[str | None, Header()] = None,
) -> Reach:
    """The share of the link. Its key comes in a header, so the logs of the API never have it."""
    share = db.scalar(select(Share).where(Share.key == x_nexus_link)) if x_nexus_link else None
    if share is None or thing_of(db, share) is None:
        raise _gone()
    if share.is_open and get_settings().open_links:
        return Reach(db, share, who)
    if who is None:
        message = "Log in with the email it was shared with."
        raise fail(status.HTTP_401_UNAUTHORIZED, "no-session", message)
    if db.get(SharePerson, (share.id, who.email)) or db.get(
        ProjectMember, (share.project_id, who.id)
    ):
        return Reach(db, share, who)
    message = (
        f"This was not shared with {who.email}. Ask whoever sent you the link to add this email, "
        "or to let anyone with the link open it."
    )
    raise fail(status.HTTP_403_FORBIDDEN, "not-for-you", message)


Shared = Annotated[Reach, Depends(opened)]


def write_down(reach: Reach) -> None:
    """The first time that a person opens what was shared with them. An owner can be removing them
    at this same moment, and then there is nothing to write."""
    if reach.visitor is None:
        return
    mine = (SharePerson.share_id == reach.share.id, SharePerson.email == reach.visitor.email)
    first = update(SharePerson).where(*mine, SharePerson.opened_at.is_(None))
    reach.db.execute(
        first.values(opened_at=now()), execution_options={"synchronize_session": False}
    )
    reach.db.commit()
