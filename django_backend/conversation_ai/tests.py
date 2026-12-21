from datetime import timedelta
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import patch

import jwt
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image as PillowImage
from rest_framework.test import APITestCase

from cnn_ai.models import Image, Project
from django.test import TestCase

from user.models import User

from .models import Conversation, Message
from .views import _openai_reply, _openai_reply_deltas


class ConversationMessageOwnershipTests(TestCase):
    def test_messages_are_scoped_to_their_conversation(self):
        user = User.objects.create(userId="user-1", userEmail="user@example.com")
        first_conversation = Conversation.objects.create(user=user)
        second_conversation = Conversation.objects.create(user=user)
        first_message = Message.objects.create(
            conversation=first_conversation, role="user", content="First"
        )
        second_message = Message.objects.create(
            conversation=second_conversation, role="user", content="Second"
        )

        self.assertEqual(
            list(first_conversation.thread.values_list("pk", flat=True)),
            [first_message.pk],
        )
        self.assertEqual(
            list(second_conversation.thread.values_list("pk", flat=True)),
            [second_message.pk],
        )


class OpenAIReplyTests(TestCase):
    @patch("conversation_ai.views.OpenAI")
    def test_requests_a_normal_response_with_assistant_history(self, mock_openai):
        user = User.objects.create(userId="user-1", userEmail="user@example.com")
        conversation = Conversation.objects.create(user=user)
        assistant_message = Message.objects.create(
            conversation=conversation,
            role="system",
            content="Hi there.",
        )
        user_message = Message.objects.create(
            conversation=conversation,
            role="user",
            content="Hello",
        )
        now = timezone.now()
        Message.objects.filter(pk=user_message.pk).update(
            created_at=now - timedelta(seconds=1)
        )
        Message.objects.filter(pk=assistant_message.pk).update(created_at=now)
        client = mock_openai.return_value.__enter__.return_value
        client.responses.create.return_value.output_text = "How can I help?"

        self.assertEqual(_openai_reply(conversation), "How can I help?")

        client.responses.create.assert_called_once_with(
            model="gpt-6-luna",
            input=[
                {"role": "user", "content": "Hello"},
                {"role": "assistant", "content": "Hi there."},
            ],
            stream=False,
        )

    @patch("conversation_ai.views.OpenAI")
    def test_requests_and_yields_openai_text_deltas(self, mock_openai):
        user = User.objects.create(userId="user-1", userEmail="user@example.com")
        conversation = Conversation.objects.create(user=user)
        Message.objects.create(conversation=conversation, role="user", content="Hello")
        client = mock_openai.return_value.__enter__.return_value
        client.responses.create.return_value = iter(
            [
                SimpleNamespace(type="response.output_text.delta", delta="Hello"),
                SimpleNamespace(type="response.output_text.delta", delta=" there"),
                SimpleNamespace(type="response.completed"),
            ]
        )

        self.assertEqual(list(_openai_reply_deltas(conversation)), ["Hello", " there"])

        client.responses.create.assert_called_once_with(
            model="gpt-6-luna",
            input=[{"role": "user", "content": "Hello"}],
            stream=True,
        )


@override_settings(
    JWT_SECRET="test-secret-for-conversation-jwt",
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
        "staticfiles": {
            "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
        },
    },
)
class CreateConversationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create(
            userId="user-1", userEmail="user@example.com"
        )
        self.token = jwt.encode(
            {"userId": self.user.userId},
            settings.JWT_SECRET,
            algorithm="HS256",
        )

    @patch("conversation_ai.views.predict_image", return_value="glass_containers")
    @patch(
        "conversation_ai.views._openai_reply",
        return_value="Try recycling this item.",
    )
    def test_creates_conversation_image_and_project_for_jwt_user(
        self, mock_openai_reply, mock_predict_image
    ):
        image_data = BytesIO()
        PillowImage.new("RGB", (1, 1)).save(image_data, format="PNG")

        response = self.client.post(
            "/conversation/create/",
            {
                "content": "How should I dispose of this?",
                "role": "user",
                "image": SimpleUploadedFile(
                    "item.png", image_data.getvalue(), content_type="image/png"
                ),
            },
            format="multipart",
            HTTP_USERJWT=self.token,
        )

        self.assertEqual(response.status_code, 200)
        mock_openai_reply.assert_called_once()
        mock_predict_image.assert_called_once()
        self.assertEqual(response.data["message"], "Try recycling this item.")
        self.assertEqual(Conversation.objects.count(), 1)
        self.assertEqual(Image.objects.count(), 1)
        project = Project.objects.get()
        self.assertEqual(response.data["id"], str(project.id))
        conversation = Conversation.objects.get()
        self.assertEqual(project.user, self.user)
        self.assertEqual(project.conversation, conversation)
        self.assertEqual(project.image_id, Image.objects.get().id)
        self.assertEqual(project.prediction, "glass_containers")
        self.assertTrue(project.image.image.name)
        self.assertEqual(conversation.thread.count(), 2)

    def test_requires_user_jwt_header(self):
        response = self.client.post(
            "/conversation/create/",
            {
                "content": "How should I dispose of this?",
                "role": "user",
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Conversation.objects.count(), 0)

    @patch("conversation_ai.views.predict_image", return_value="glass_containers")
    @patch(
        "conversation_ai.views._openai_reply_deltas",
        return_value=iter(["Try recycling ", "this item."]),
    )
    def test_streams_creation_reply_with_project_id(
        self, mock_reply_deltas, mock_predict_image
    ):
        image_data = BytesIO()
        PillowImage.new("RGB", (1, 1)).save(image_data, format="PNG")

        response = self.client.post(
            "/conversation/create/",
            {
                "role": "user",
                "image": SimpleUploadedFile(
                    "item.png", image_data.getvalue(), content_type="image/png"
                ),
            },
            format="multipart",
            HTTP_USERJWT=self.token,
            HTTP_ACCEPT="text/event-stream",
        )
        body = b"".join(response.streaming_content).decode("utf-8")

        self.assertEqual(response.status_code, 200)
        self.assertIn("text/event-stream", response["Content-Type"])
        self.assertIn('"projectId":', body)
        self.assertIn('"content": "Try recycling "', body)
        self.assertTrue(body.endswith("data: [DONE]\n\n"))
        mock_reply_deltas.assert_called_once()
        mock_predict_image.assert_called_once()


@override_settings(JWT_SECRET="test-secret-for-conversation-jwt")
class ContinueConversationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create(
            userId="user-1", userEmail="user@example.com"
        )
        self.conversation = Conversation.objects.create(user=self.user)
        Message.objects.create(
            conversation=self.conversation,
            role="user",
            content="How should I recycle glass?",
        )
        self.token = jwt.encode(
            {
                "userId": self.user.userId,
                "conversationId": str(self.conversation.id),
            },
            settings.JWT_SECRET,
            algorithm="HS256",
        )

    @patch(
        "conversation_ai.views._openai_reply",
        return_value="Rinse it and place it in the glass bin.",
    )
    def test_returns_a_normal_json_reply(self, mock_openai_reply):
        response = self.client.post(
            "/conversation/continue/",
            {"role": "user", "content": "What about the lid?"},
            format="json",
            HTTP_X_JWT_ID=self.token,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {"response": "Rinse it and place it in the glass bin."},
        )
        self.assertEqual(response["Content-Type"], "application/json")
        mock_openai_reply.assert_called_once_with(self.conversation)
        self.assertEqual(self.conversation.thread.count(), 3)

    @patch(
        "conversation_ai.views._openai_reply_deltas",
        return_value=iter(["Rinse it ", "and recycle it."]),
    )
    def test_streams_continued_reply_and_saves_completed_message(
        self, mock_reply_deltas
    ):
        response = self.client.post(
            "/conversation/continue/",
            {"role": "user", "content": "What about the lid?"},
            format="json",
            HTTP_X_JWT_ID=self.token,
            HTTP_ACCEPT="text/event-stream",
        )
        body = b"".join(response.streaming_content).decode("utf-8")

        self.assertEqual(response.status_code, 200)
        self.assertIn("text/event-stream", response["Content-Type"])
        self.assertIn('"content": "Rinse it "', body)
        self.assertTrue(body.endswith("data: [DONE]\n\n"))
        mock_reply_deltas.assert_called_once_with(self.conversation)
        assistant_message = self.conversation.thread.order_by(
            "created_at", "pk"
        ).last()
        self.assertEqual(assistant_message.role, "system")
        self.assertEqual(assistant_message.content, "Rinse it and recycle it.")
