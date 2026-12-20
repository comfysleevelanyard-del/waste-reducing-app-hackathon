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
import os
from openai import OpenAI, OpenAIError

client = OpenAI(
    api_key=os.getenv("OPENAI_API_KEY"),
    timeout=60.0,
)
logger = logging.getLogger(__name__)


def _ollama_reply_chunks(conversation):
    stream = client.chat.completions.create(
        model="gpt-6-luna",
        messages=conversation,
        stream=True,
    )
    for chunk in stream:
        if chunk.choices and chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content


def _save_assistant_reply(conversation, reply_parts):
    return models.Message.objects.create(
        conversation=conversation,
        role="system",
        content="".join(reply_parts),
    )


def _stream_ollama_reply(conversation, project_id=None):
    def events():
        if project_id is not None:
            yield f"data: {json.dumps({'projectId': project_id})}\n\n"

        reply_parts = []
        try:
            for content in _ollama_reply_chunks(conversation):
                reply_parts.append(content)
                yield f"data: {json.dumps({'content': content})}\n\n"
        except OpenAIError:
            logger.exception("OpenAi failed while streaming a conversation reply")
            yield (
                "data: "
                + json.dumps({"error": "Could not generate an assistant response."})
                + "\n\n"
            )
            return

        _save_assistant_reply(conversation, reply_parts)
        yield "data: [DONE]\n\n"

    response = StreamingHttpResponse(
        events(),
        content_type="text/event-stream; charset=utf-8",
    )
    response["Cache-Control"] = "no-cache"
    response["X-Accel-Buffering"] = "no"
    return response


def _collect_ollama_reply(conversation):
    try:
        reply_parts = list(_ollama_reply_chunks(conversation))
    except OpenAIError:
        logger.exception("OpenAi failed while generating a conversation reply")
        return None

    _save_assistant_reply(conversation, reply_parts)
    return "".join(reply_parts)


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
        message = models.Message.objects.create(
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
        messages = [{"content": msg.content, "role": msg.role} for msg in [message]]
        return _stream_ollama_reply(messages, project_id=str(project.id))

    reply = _collect_ollama_reply(conversation)
    if reply is None:
        return Response(
            {"error": "Could not generate an assistant response."},
            status=502,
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

    new_message = models.Message.objects.create(
        conversation=conversation,
        role=clean_data.get("role"),
        content=clean_data.get("content"),
    )
    messages = models.Message.objects.filter(conversation=conversation)

    if request.accepted_media_type == "text/event-stream":
        return _stream_ollama_reply(conversation)

    reply = _collect_ollama_reply([messages, new_message])
    if reply is None:
        return Response(
            {"error": "Could not generate an assistant response."},
            status=502,
        )
    return Response({"response": reply})
