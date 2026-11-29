from fastapi.testclient import TestClient

from processor.main import app

client = TestClient(app)


def test_liveness_endpoint_reports_processor_service() -> None:
    response = client.get("/health/live")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "processor"}


def test_readiness_endpoint_reports_application_check() -> None:
    response = client.get("/health/ready")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ready",
        "checks": {"application": "ok"},
    }
