from datetime import timedelta
from io import BytesIO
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
from .views import _openai_reply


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
