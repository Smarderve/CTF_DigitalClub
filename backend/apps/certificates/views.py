from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.certificates import services
from common.permissions import SessionAccount, SecureAPIView


class MyCertificatesView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response({"official": services.official_certificate_state(request.user)})


class MyCertificateDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        return Response(services.participant_certificate(request.user, pk))
