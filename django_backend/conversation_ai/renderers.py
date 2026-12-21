from rest_framework.renderers import BaseRenderer, JSONRenderer


class ServerSentEventRenderer(BaseRenderer):
    media_type = "text/event-stream"
    format = "txt"

    def render(self, data, accepted_media_type=None, renderer_context=None):
        if data is None:
            return b""
        return JSONRenderer().render(data, accepted_media_type, renderer_context)
