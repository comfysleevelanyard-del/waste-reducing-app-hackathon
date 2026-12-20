from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient


@override_settings(JWT_SECRET="test-secret")
class InvalidJwtResponseTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    def test_projects_endpoint_returns_json_for_invalid_jwt(self):
        response = self.client.post(
            "/cnn/get/",
            {},
            format="json",
            HTTP_USERJWT="invalid",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"error": "Invalid or expired UserJWT"})

    def test_conversation_endpoint_returns_json_for_invalid_jwt(self):
        response = self.client.post(
            "/cnn/id/",
            {"id": "00000000-0000-0000-0000-000000000000"},
            format="json",
            HTTP_USERJWT="invalid",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"error": "Invalid or expired UserJWT"})
