from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.submissions import services
from common.permissions import SessionAccount, SecureAPIView


class SubmissionListCreateView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        event_slug = request.query_params.get("event")
        history = services.my_submission_history(request.user, event_slug=event_slug)
        return Response({"results": [services.submission_payload(item) for item in history], "count": len(history)})

    def post(self, request):
        result = services.submit_flag(
            request.user,
            challenge_id=request.data.get("challenge_id", request.data.get("challenge")),
            flag=request.data.get("flag", ""),
            request=request,
        )
        return Response(result)
