import builtins
import json
import logging
from functools import lru_cache
from io import BytesIO
from pathlib import Path

import keras
import numpy as np
from django.db import transaction
from django.http import StreamingHttpResponse
from . import models
from rest_framework.decorators import api_view, renderer_classes
from rest_framework.renderers import JSONRenderer
from . import serializers
from .renderers import ServerSentEventRenderer
from user.models import User
from cnn_ai.models import Image, Project
from rest_framework.response import Response
from django.conf import settings
import jwt
from openai import OpenAI, OpenAIError

logger = logging.getLogger(__name__)


class OpenAIResponseError(Exception):
    pass


def _openai_reply_deltas(conversation):
    messages = [
        {
            "role": "assistant" if message["role"] == "system" else message["role"],
            "content": message["content"],
        }
        for message in conversation.thread.order_by("created_at", "pk").values(
            "role", "content"
        )
    ]

    with OpenAI(timeout=10000.0) as client:
        stream = client.responses.create(
            model="gpt-6-luna",
            input=messages,
            stream=True,
        )
        completed = False
        for event in stream:
            if event.type == "response.output_text.delta":
                yield event.delta
            elif event.type == "response.completed":
                completed = True
            elif event.type in {"error", "response.failed", "response.incomplete"}:
                raise OpenAIResponseError
        if not completed:
            raise OpenAIResponseError


def _openai_reply(conversation):
    messages = [
        {
            "role": "assistant" if message["role"] == "system" else message["role"],
            "content": message["content"],
        }
        for message in conversation.thread.order_by("created_at", "pk").values(
            "role", "content"
        )
    ]

    with OpenAI(timeout=10000.0) as client:
        response = client.responses.create(
            model="gpt-6-luna",
            input=messages,
            stream=False,
        )
    return response.output_text


def _sse_message(data):
    return f"data: {json.dumps(data)}\n\n"


def _stream_openai_reply(conversation, project_id=None):
    def events():
        if project_id is not None:
            yield _sse_message({"projectId": project_id})

        reply_parts = []
        try:
            for delta in _openai_reply_deltas(conversation):
                reply_parts.append(delta)
                yield _sse_message({"content": delta})
        except (OpenAIError, OpenAIResponseError):
            logger.exception("OpenAI failed while streaming a conversation reply")
            yield _sse_message(
                {"error": "Could not generate an assistant response."}
            )
            return

        models.Message.objects.create(
            conversation=conversation,
            role="system",
            content="".join(reply_parts),
        )
        yield "data: [DONE]\n\n"

    response = StreamingHttpResponse(
        events(),
        content_type="text/event-stream; charset=utf-8",
    )
    response["Cache-Control"] = "no-cache"
    response["X-Accel-Buffering"] = "no"
    return response


WASTE_CLASSES = (
    "batteries",
    "cans_all_type",
    "ceramic_product",
    "coffee_tea_bags",
    "diapers",
    "e-waste",
    "egg_shells",
    "food_scraps",
    "glass_containers",
    "kitchen_waste",
    "paints",
    "paper_products",
    "plastic_bottles",
    "platics_bags_wrappers",
    "sanitary_napkin",
    "stroform_product",
    "yard_trimmings",
)


@lru_cache(maxsize=1)
def load_waste_classifier():
    builtins.keras = keras
    return keras.models.load_model(
        Path(__file__).with_name("waste_classification_model.keras"),
        custom_objects={
            "preprocess_input": keras.applications.mobilenet_v2.preprocess_input
        },
        safe_mode=False,
    )


def predict_image(image_file):
    image_file.seek(0)
    image = keras.utils.load_img(BytesIO(image_file.read()), target_size=(224, 224))
    image_file.seek(0)
    image_batch = np.expand_dims(keras.utils.img_to_array(image), axis=0)
    scores = load_waste_classifier().predict(image_batch, verbose=0)
    return WASTE_CLASSES[int(np.argmax(scores[0]))]


def parse_jwt(token: str):
    secret_bytes = settings.JWT_SECRET.encode("utf-8")

    try:
        payload = jwt.decode(
            token,
            secret_bytes,
            algorithms=["HS256"],
        )
        return payload
    except jwt.ExpiredSignatureError:
        raise ValueError("Token has expired")
    except jwt.InvalidTokenError as e:
        raise ValueError(f"Invalid token: {e}")


@api_view(["POST"])
@renderer_classes([JSONRenderer, ServerSentEventRenderer])
def create_conversation(request):
    user_jwt = request.headers.get("UserJWT")
    if not user_jwt:
        return Response({"error": "Missing UserJWT header"}, status=400)

    try:
        payload = parse_jwt(user_jwt)
    except ValueError:
        return Response({"error": "Invalid or expired UserJWT"}, status=401)

    user_id = payload.get("userId")
    if not user_id:
        return Response({"error": "UserJWT is missing userId"}, status=401)

    try:
        user = User.objects.get(userId=user_id)
    except User.DoesNotExist:
        return Response({"error": "User not found"}, status=404)

    data = serializers.CreateConversationSerializer(data=request.data)

    if not data.is_valid():
        return Response(data.errors, status=400)

    clean_data = data.validated_data
    prediction = predict_image(clean_data["image"])
    with transaction.atomic():
        conversation = models.Conversation.objects.create(user=user)
        models.Message.objects.create(
            conversation=conversation,
            role=clean_data["role"],
            content=f"How do you dispose of {" ".join(prediction.split("_"))}",
        )
        image = Image.objects.create(image=clean_data["image"])
        project = Project.objects.create(
            prediction=prediction,
            image=image,
            conversation=conversation,
            user=user,
        )

    if request.accepted_media_type == "text/event-stream":
        return _stream_openai_reply(conversation, project_id=str(project.id))

    try:
        reply = _openai_reply(conversation)
    except OpenAIError:
        logger.exception("OpenAI failed while creating a conversation reply")
        return Response(
            {"error": "Could not generate an assistant response."},
            status=502,
        )
    models.Message.objects.create(
        conversation=conversation,
        role="system",
        content=reply,
    )
    return Response({"message": reply, "id": str(project.id)})


@api_view(["POST"])
@renderer_classes([JSONRenderer, ServerSentEventRenderer])
def continue_conversation(request):
    user_jwt = request.headers.get("X-Jwt-Id")
    if not user_jwt:
        return Response({"error": "Missing X-Jwt-Id header"}, status=400)

    try:
        payload = parse_jwt(user_jwt)
    except ValueError:
        return Response({"error": "Invalid or expired X-Jwt-Id"}, status=401)

    data = serializers.ContinueConversationSerializer(data=request.data)
    if not data.is_valid():
        return Response(data.errors, status=400)

    clean_data = data.validated_data
    try:
        user = User.objects.get(userId=payload.get("userId"))
        conversation = models.Conversation.objects.get(id=payload.get("conversationId"))
    except (User.DoesNotExist, models.Conversation.DoesNotExist):
        return Response({"error": "Conversation not found."}, status=404)

    if user.id != conversation.user_id:
        return Response({"error": "Authentication Failed"}, status=403)

    models.Message.objects.create(
        conversation=conversation,
        role=clean_data.get("role"),
        content=clean_data.get("content"),
    )

    if request.accepted_media_type == "text/event-stream":
        return _stream_openai_reply(conversation)

    try:
        reply = _openai_reply(conversation)
    except OpenAIError:
        logger.exception("OpenAI failed while generating a conversation reply")
        return Response(
            {"error": "Could not generate an assistant response."},
            status=502,
        )
    models.Message.objects.create(
        conversation=conversation,
        role="system",
        content=reply,
    )
    return Response({"response": reply})
