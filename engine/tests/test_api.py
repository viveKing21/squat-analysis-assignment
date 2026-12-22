from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_and_health():
    root = client.get("/")
    assert root.status_code == 200
    assert root.json()["name"] == "SquatLens Engine"

    health = client.get("/api/health")
    assert health.status_code == 200
    data = health.json()
    assert data["status"] == "ok"
    assert data["pose_model_exists"] is True
    assert data["limits"]["max_duration_s"] == 60
    assert ".mp4" in data["limits"]["formats"]
    assert "api_key" not in str(data).lower()


def test_skill_endpoint_returns_criteria_with_sources():
    res = client.get("/api/skill")
    assert res.status_code == 200
    data = res.json()
    assert data["skill"]["id"] == "squat"
    assert len(data["criteria"]) == 12
    assert data["instructions_markdown"].startswith("# Barbell Squat")
    for c in data["criteria"]:
        assert c["source"]["reference_page"] >= 1
        assert c["source"]["quote"]
    assert any(a["id"] == "bar_deviation_tolerance" for a in data["assumptions"])


def test_unsupported_format_is_rejected_with_clear_error():
    res = client.post("/api/analyses", files={"file": ("squat.txt", b"not a video", "text/plain")})
    assert res.status_code == 415
    err = res.json()["error"]
    assert err["code"] == "unsupported_format"
    assert "MP4" in err["message"]


def test_missing_job_returns_404():
    res = client.get("/api/analyses/doesnotexist")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "not_found"


def test_frame_path_traversal_is_blocked():
    res = client.get("/api/analyses/nope/frames/..%2F..%2Fsecret.jpg")
    assert res.status_code in {400, 404}
