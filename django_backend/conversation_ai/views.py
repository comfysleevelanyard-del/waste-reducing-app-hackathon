import builtins
from functools import lru_cache
from io import BytesIO
from pathlib import Path

import keras
import numpy as np
from django.db import transaction
from . import models
from rest_framework.decorators import api_view
from . import serializers
from user.models import User
from cnn_ai.models import Image, Project
from rest_framework.response import Response
from django.conf import settings
import jwt
import os
from ollama import Client

ollama_client = Client(host=os.getenv("OLLAMA_HOST"))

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

    response = ollama_client.chat(
        model="llama3.2",
        messages=list(conversation.thread.all().values("role", "content")),
    )
    reply = response.message.content
    models.Message.objects.create(
        conversation=conversation, role="system", content=reply
    )
    return Response({"message": reply, "id": str(project.id)})


@api_view(["POST"])
def continue_conversation(request):
    user_jwt = request.headers.get("X-Jwt-Id")
    jwt = parse_jwt(user_jwt)
    data = serializers.ContinueConversationSerializer(data=request.data)
    if data.is_valid():
        clean_data = data.validated_data
        user = User.objects.get(userId=jwt.get("userId"))

        conversation = models.Conversation.objects.get(id=jwt.get("conversationId"))
        if user.id != conversation.user.id:
            return Response({"message": "Authentication Failed"})

        models.Message.objects.create(
            conversation=conversation,
            role=clean_data.get("role"),
            content=clean_data.get("content"),
        )

        response = ollama_client.chat(
            model="llama3.2",
            messages=list(conversation.thread.all().values("role", "content")),
        )

        reply = response.message.content

        models.Message.objects.create(
            conversation=conversation, role="system", content=reply
        )
        return Response({"response": reply})
