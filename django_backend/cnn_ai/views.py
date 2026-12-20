from django.shortcuts import render
from rest_framework.response import Response
from rest_framework.decorators import api_view
from .models import Image, Project
from user.models import User
from django.core import serializers
from conversation_ai.models import Conversation, Message

import base64
import jwt
from django.conf import settings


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
def get_projects_for_user(request):
    token = request.headers.get("UserJWT")

    if not token:
        return Response({"error": "Missing UserJWT header"}, status=400)

    try:
        parsed_token = parse_jwt(token)
    except ValueError:
        return Response({"error": "Invalid or expired UserJWT"}, status=401)

    user_id = parsed_token.get("userId")

    user = User.objects.get(userId=user_id)

    projects = Project.objects.filter(user=user).order_by("-created_at")

    filtered_projects = []

    for project in projects:
        filtered_projects.append(
            {
                "prediction": project.prediction,
                "image": project.image.image.url,
                "user": project.user.userId,
                "id": project.id,
            }
        )

    return Response({"projects": filtered_projects}, status=200)


@api_view(["POST"])
def get_converstaion_by_id(request):
    token = request.headers.get("UserJWT")

    if not token:
        return Response({"error": "Missing UserJWT header"}, status=400)

    data = request.data or {}
    if not isinstance(data, dict):
        return Response({"error": "Expected JSON body with project id"}, status=400)

    try:
        parsed_token = parse_jwt(token)
    except ValueError:
        return Response({"error": "Invalid or expired UserJWT"}, status=401)

    user_id = parsed_token.get("userId")

    user = User.objects.get(userId=user_id)

    project_id = data.get("id")
    print(project_id)
    if not project_id:
        return Response({"error": "Missing project id"}, status=400)

    project = Project.objects.get(id=project_id)

    if project.user.userId != user.userId:
        return Response({"message": "failed; not authenticated"})

    conversation = project.conversation
    messages = (
        Message.objects.filter(conversation=conversation).order_by(
            "created_at", "pk"
        )
        if conversation
        else Message.objects.none()
    )

    filtered_messages = []

    for message in messages:
        filtered_messages.append(
            {"id": message.id, "message": message.content, "role": message.role}
        )

    filtered_project = {
        "id": project.id,
        "image": project.image.image.url,
        "prediction": project.prediction,
        "conversationId": conversation.id if conversation else None,
        "messages": filtered_messages,
    }

    return Response(filtered_project)
