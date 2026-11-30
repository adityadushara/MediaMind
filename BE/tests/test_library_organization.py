from uuid import UUID

import pytest


LIBRARY = "/api/v1/library"
OTHER_OWNER = {"X-Dev-User-Id": str(UUID(int=2))}


def create_item(client, *, headers=None, **fields):
    response = client.post(LIBRARY, json={"title": "Organization fixture", "content_type": "book", **fields}, headers=headers)
    assert response.status_code == 201, response.json()
    return response.json()


def test_organization_round_trip_and_archived_detail(client):
    item = create_item(client, overview="Original notes", user_rating=7.5)
    defaults = {"favorite": False, "archived": False, "tags": [], "collections": []}
    assert {field: item[field] for field in defaults} == defaults
    detail_url = f"{LIBRARY}/{item['id']}"
    patch = client.patch(detail_url, json={
        "favorite": True,
        "archived": True,
        "tags": ["  Zeta\t Ideas  ", " Alpha ", "zeta   ideas"],
        "collections": ["  Reading\n List ", "READING list", "Later"],
    })
    assert patch.status_code == 200
    assert patch.json()["tags"] == ["zeta ideas", "alpha"]
    assert patch.json()["collections"] == ["reading list", "later"]
    assert client.get(LIBRARY).json() == {"total": 0, "items": []}

    detail = client.get(detail_url)
    assert detail.status_code == 200
    assert {field: detail.json()[field] for field in defaults} == {
        "favorite": True, "archived": True, "tags": ["zeta ideas", "alpha"], "collections": ["reading list", "later"],
    }
    assert detail.json()["overview"] == "Original notes"
    assert detail.json()["user_rating"] == 7.5
    assert client.get(f"{LIBRARY}/stats").json()["total"] == 1
    assert client.get(detail_url, headers=OTHER_OWNER).status_code == 404
    assert client.patch(detail_url, json={"archived": False}, headers=OTHER_OWNER).status_code == 404

    reopened = client.patch(detail_url, json={"archived": False, "tags": []})
    assert reopened.status_code == 200
    listed = client.get(LIBRARY).json()
    assert listed["total"] == 1
    assert {field: listed["items"][0][field] for field in defaults} == {
        "favorite": True, "archived": False, "tags": [], "collections": ["reading list", "later"],
    }


def test_organization_filters_match_exact_labels_and_compose_before_pagination(client):
    label = '50%_ "PLAN"'
    organization = {"favorite": True, "tags": [f"  {label} "], "collections": [" Reading  List "]}
    first = create_item(client, title="A first", **organization)
    second = create_item(client, title="B second", **organization)
    archived = create_item(client, title="C archived", archived=True, **organization)
    partial_tag = create_item(client, title="D partial tag", **{**organization, "tags": [f"{label} suffix"]})
    create_item(client, title="E partial collection", **{**organization, "collections": ["reading lists"]})
    ordinary = create_item(client, title="F ordinary", **{**organization, "favorite": False})
    create_item(client, title="G different type", content_type="movie", **organization)
    other = create_item(client, headers=OTHER_OWNER, title="H private", **organization)

    assert first["tags"] == [label.lower()]
    assert first["collections"] == ["reading list"]
    params = {
        "favorite": True, "tag": f"\t{label} ", "collection": "READING\tlist", "content_type": "book",
        "sort_by": "title", "order": "asc", "limit": 1,
    }
    page = client.get(LIBRARY, params=params).json()
    assert page["total"] == 2
    assert [item["id"] for item in page["items"]] == [first["id"]]
    page = client.get(LIBRARY, params={**params, "offset": 1}).json()
    assert page["total"] == 2
    assert [item["id"] for item in page["items"]] == [second["id"]]
    for option, expected in [
        ({"archived": True}, archived),
        ({"archived": False, "favorite": False}, ordinary),
        ({"tag": f"{label} suffix"}, partial_tag),
    ]:
        result = client.get(LIBRARY, params={**params, **option}).json()
        assert result["total"] == 1
        assert [item["id"] for item in result["items"]] == [expected["id"]]
    result = client.get(LIBRARY, params=params, headers=OTHER_OWNER).json()
    assert result["total"] == 1
    assert [item["id"] for item in result["items"]] == [other["id"]]


@pytest.mark.parametrize("fields", [
    {"favorite": None},
    {"archived": None},
    {"tags": None},
    {"collections": None},
    {"favorite": "false"},
    {"archived": 1},
    {"tags": [" \t "]},
    {"collections": ["x" * 49]},
    {"collections": [1]},
    {"tags": [f"tag {index}" for index in range(25)]},
])
def test_invalid_organization_payload_is_rejected(client, fields):
    item = create_item(client)
    response = client.patch(f"{LIBRARY}/{item['id']}", json={"title": "Do not save", **fields})
    assert response.status_code == 422
    assert client.get(f"{LIBRARY}/{item['id']}").json()["title"] == item["title"]
    assert client.post(LIBRARY, json={"title": "Invalid", "content_type": "book", **fields}).status_code == 422


@pytest.mark.parametrize("params", [
    {"tag": "  "},
    {"collection": "x" * 49},
    {"archived": "not-a-boolean"},
    {"favorite": "not-a-boolean"},
])
def test_invalid_organization_filters_are_rejected(client, params):
    assert client.get(LIBRARY, params=params).status_code == 422


def test_organization_label_limits_apply_after_normalization(client):
    tags = ["X" * 48, *[f"Tag {index}" for index in range(23)]]
    item = create_item(client, tags=[*tags, "  tag   0 "], collections=tags)
    assert item["tags"] == [tag.lower() for tag in tags]
    assert item["collections"] == item["tags"]
