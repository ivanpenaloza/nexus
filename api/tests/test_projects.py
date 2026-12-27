def test_create_and_list_projects(ada, project):
    listed = ada.get("/projects").json()
    assert [(p["key"], p["role"], p["created_by"]) for p in listed] == [
        ("retail-risk", "owner", "ada@bank.com")
    ]

    taken = ada.post("/projects", json={"key": "retail-risk", "name": "Again"})
    assert taken.json()["detail"]["error"] == "key-taken"

    odd = ada.post("/projects", json={"key": "Retail Risk", "name": "Odd"})
    assert odd.status_code == 422


def test_someone_who_is_not_a_member_cannot_read_or_see_the_project(ada, grace, project):
    assert grace.get("/projects").json() == []
    for path in ("", "/models", "/evaluations", "/activity", "/members"):
        answer = grace.get(f"/projects/retail-risk{path}")
        assert answer.status_code == 403, path
        assert answer.json()["detail"]["error"] == "not-a-member"
    assert grace.get("/projects/no-such-project").status_code == 404


def test_roles_viewer_reads_editor_writes_owner_manages(ada, grace, project):
    assert (
        ada.put(
            "/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "viewer"}
        ).status_code
        == 200
    )
    assert grace.get("/projects/retail-risk").json()["role"] == "viewer"

    new_model = {"key": "pd-cards", "name": "PD cards", "model_type": "binary"}
    refused = grace.post("/projects/retail-risk/models", json=new_model)
    assert refused.status_code == 403
    assert refused.json()["detail"]["error"] == "not-allowed"

    ada.put("/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "editor"})
    assert grace.post("/projects/retail-risk/models", json=new_model).status_code == 201
    assert grace.patch("/projects/retail-risk", json={"name": "Mine now"}).status_code == 403
    assert (
        grace.put(
            "/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "owner"}
        ).status_code
        == 403
    )


def test_a_project_keeps_at_least_one_owner(ada, grace, project):
    demote = ada.put(
        "/projects/retail-risk/members", json={"email": "ada@bank.com", "role": "viewer"}
    )
    assert demote.json()["detail"]["error"] == "last-owner"
    assert (
        ada.delete("/projects/retail-risk/members/ada@bank.com").json()["detail"]["error"]
        == "last-owner"
    )

    ada.put("/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "owner"})
    assert ada.delete("/projects/retail-risk/members/ada@bank.com").status_code == 204
    assert ada.get("/projects/retail-risk").status_code == 403


def test_adding_an_unknown_user_is_explained(ada, project):
    answer = ada.put(
        "/projects/retail-risk/members", json={"email": "nobody@bank.com", "role": "viewer"}
    )
    assert answer.json()["detail"]["error"] == "no-such-user"


def test_every_change_is_in_the_activity_log(ada, grace, project):
    ada.patch("/projects/retail-risk", json={"description": "Card and loan models"})
    ada.put("/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "editor"})
    grace.post(
        "/projects/retail-risk/models",
        json={"key": "pd-cards", "name": "PD cards", "model_type": "binary"},
    )

    log = ada.get("/projects/retail-risk/activity").json()
    assert [(line["user_name"], line["action"], line["target"]) for line in log] == [
        ("grace@bank.com", "model.registered", "pd-cards"),
        ("ada@bank.com", "member.set", "grace@bank.com"),
        ("ada@bank.com", "project.updated", "retail-risk"),
        ("ada@bank.com", "project.created", "retail-risk"),
    ]
    assert log[1]["detail"] == {"role": "editor"}
