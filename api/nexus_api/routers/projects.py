from fastapi import APIRouter, status
from sqlalchemy import func, select

from nexus_api import audit
from nexus_api.deps import Caller, Db, Owned, Viewable, fail
from nexus_api.models import (
    Account,
    AuditRecord,
    Evaluation,
    Model,
    Project,
    ProjectMember,
    ProjectTool,
)
from nexus_api.schemas import (
    ActivityOut,
    MemberIn,
    MemberOut,
    ProjectIn,
    ProjectOut,
    ProjectPatch,
)

router = APIRouter(prefix="/projects", tags=["projects"])


def _out(db, project: Project, role: str) -> ProjectOut:
    out = ProjectOut.model_validate(project)
    out.role = role
    out.models = db.scalar(select(func.count()).where(Model.project_id == project.id))
    out.evaluations = db.scalar(select(func.count()).where(Evaluation.project_id == project.id))
    return out


def _role(db, project: Project, caller: Account) -> str:
    return db.get(ProjectMember, (project.id, caller.id)).role


@router.get("", response_model=list[ProjectOut])
def list_projects(db: Db, caller: Caller):
    """The projects the caller is a member of."""
    rows = db.execute(
        select(Project, ProjectMember.role)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.account_id == caller.id)
        .order_by(Project.name)
    ).all()
    return [_out(db, project, role) for project, role in rows]


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectIn, db: Db, caller: Caller):
    if db.scalar(select(Project).where(Project.key == body.key)):
        raise fail(409, "key-taken", "A project with that identifier already exists.")
    project = Project(
        key=body.key,
        name=body.name.strip(),
        description=body.description.strip(),
        created_by=caller.user_name,
    )
    project.members.append(ProjectMember(account_id=caller.id, role="owner"))
    db.add(project)
    db.flush()
    db.add(
        ProjectTool(
            project_id=project.id,
            kind="country_map",
            name="Country map",
            created_by=caller.user_name,
        )
    )
    audit.record(db, caller.user_name, "project.created", project=project, target=project.key)
    db.commit()
    return _out(db, project, "owner")


@router.get("/{project_key}", response_model=ProjectOut)
def get_project(project: Viewable, db: Db, caller: Caller):
    return _out(db, project, _role(db, project, caller))


@router.patch("/{project_key}", response_model=ProjectOut)
def update_project(body: ProjectPatch, project: Owned, db: Db, caller: Caller):
    changes = body.model_dump(exclude_none=True)
    for field, value in changes.items():
        setattr(project, field, value.strip())
    audit.record(
        db, caller.user_name, "project.updated", project=project, target=project.key, **changes
    )
    db.commit()
    return _out(db, project, "owner")


@router.get("/{project_key}/members", response_model=list[MemberOut])
def list_members(project: Viewable, db: Db):
    rows = db.execute(
        select(Account.user_name, ProjectMember.role)
        .join(ProjectMember, ProjectMember.account_id == Account.id)
        .where(ProjectMember.project_id == project.id)
        .order_by(Account.user_name)
    ).all()
    return [MemberOut(user=user, role=role) for user, role in rows]


def _owners(db, project: Project) -> int:
    return db.scalar(
        select(func.count()).where(
            ProjectMember.project_id == project.id, ProjectMember.role == "owner"
        )
    )


@router.put("/{project_key}/members", response_model=MemberOut)
def set_member(body: MemberIn, project: Owned, db: Db, caller: Caller):
    """Add someone to the project, or change their role."""
    account = db.scalar(select(Account).where(Account.user_key == body.user.strip().lower()))
    if account is None:
        raise fail(404, "no-such-user", "There is no user with that name.")
    member = db.get(ProjectMember, (project.id, account.id))
    if member and member.role == "owner" and body.role != "owner" and _owners(db, project) == 1:
        raise fail(409, "last-owner", "A project needs at least one owner.")
    if member:
        member.role = body.role
    else:
        db.add(ProjectMember(project_id=project.id, account_id=account.id, role=body.role))
    audit.record(
        db,
        caller.user_name,
        "member.set",
        project=project,
        target=account.user_name,
        role=body.role,
    )
    db.commit()
    return MemberOut(user=account.user_name, role=body.role)


@router.delete("/{project_key}/members/{user}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(user: str, project: Owned, db: Db, caller: Caller):
    account = db.scalar(select(Account).where(Account.user_key == user.strip().lower()))
    member = db.get(ProjectMember, (project.id, account.id)) if account else None
    if member is None:
        raise fail(404, "not-a-member", "That user is not a member of this project.")
    if member.role == "owner" and _owners(db, project) == 1:
        raise fail(409, "last-owner", "A project needs at least one owner.")
    db.delete(member)
    audit.record(db, caller.user_name, "member.removed", project=project, target=account.user_name)
    db.commit()


@router.get("/{project_key}/activity", response_model=list[ActivityOut])
def activity(project: Viewable, db: Db, limit: int = 100):
    """What changed in the project, newest first."""
    return db.scalars(
        select(AuditRecord)
        .where(AuditRecord.project_id == project.id)
        .order_by(AuditRecord.id.desc())
        .limit(min(max(limit, 1), 500))
    ).all()
