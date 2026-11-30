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


def test_webpage_extraction_route_declares_response_fields() -> None:
    schema = client.get("/openapi.json").json()
    operation = schema["paths"]["/extract/webpage"]["post"]

    assert operation["requestBody"]["content"]["application/json"]
    assert operation["responses"]["200"]["content"]["application/json"]
