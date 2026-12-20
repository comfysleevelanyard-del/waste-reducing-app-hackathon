from datetime import timedelta

import jwt
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from conversation_ai.models import Conversation, Message
from user.models import User
from .models import Image, Project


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


@override_settings(
    JWT_SECRET="test-secret-for-message-ordering-32",
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
        "staticfiles": {
            "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
        },
    },
)
class ConversationMessageOrderingTests(TestCase):
    def test_conversation_messages_are_oldest_first(self):
        user = User.objects.create(userId="user-1", userEmail="user@example.com")
        conversation = Conversation.objects.create(user=user)
        image = Image.objects.create(
            image=SimpleUploadedFile(
                "item.png", b"image", content_type="image/png"
            )
        )
        project = Project.objects.create(
            prediction="glass_containers",
            image=image,
            conversation=conversation,
            user=user,
        )
        newer = Message.objects.create(
            conversation=conversation,
            role="system",
            content="Newer reply",
        )
        older = Message.objects.create(
            conversation=conversation,
            role="user",
            content="Older question",
        )
        now = timezone.now()
        Message.objects.filter(pk=older.pk).update(
            created_at=now - timedelta(seconds=1)
        )
        Message.objects.filter(pk=newer.pk).update(created_at=now)
        token = jwt.encode(
            {"userId": user.userId},
            settings.JWT_SECRET,
            algorithm="HS256",
        )

        response = self.client.post(
            "/cnn/id/",
            {"id": str(project.id)},
            format="json",
            HTTP_USERJWT=token,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [message["message"] for message in response.data["messages"]],
            ["Older question", "Newer reply"],
        )

    def test_conversation_endpoint_returns_json_for_invalid_jwt(self):
        response = self.client.post(
            "/cnn/id/",
            {"id": "00000000-0000-0000-0000-000000000000"},
            format="json",
            HTTP_USERJWT="invalid",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"error": "Invalid or expired UserJWT"})
