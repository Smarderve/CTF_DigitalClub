from django.conf import settings
from django.http import HttpResponse
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from apps.certificates import services
from apps.certificates.models import Certificate
from common.exceptions import ApiError
from common.permissions import SessionAccount, SecureAPIView


def _pdf_response(content: bytes, filename: str, *, download: bool) -> HttpResponse:
    response = HttpResponse(content, content_type="application/pdf")
    disposition = "attachment" if download else "inline"
    response["Content-Disposition"] = f'{disposition}; filename="{filename}"'
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    # Certificate PDFs are designed to be shown inline inside the authenticated
    # preview on the KIUT Cyber Competition frontend. Restrict framing to the
    # configured public frontend origin instead of the site-wide DENY default.
    public_base = (getattr(settings, "CERTIFICATE_PUBLIC_BASE_URL", "") or "").rstrip("/")
    response["X-Frame-Options"] = "SAMEORIGIN"
    response["Content-Security-Policy"] = (
        f"frame-ancestors 'self' {public_base}" if public_base else "frame-ancestors 'self'"
    )
    return response


class MyCertificatesView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response({"official": services.official_certificate_state(request.user)})


class MyCertificateDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        return Response(services.participant_certificate(request.user, pk))


class MyCertificatePdfView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        content = services.participant_certificate_pdf(request.user, pk)
        reference = "".join(
            character
            for character in (Certificate.objects.filter(pk=pk, user=request.user).values_list("reference", flat=True).first() or str(pk))
            if character.isalnum() or character in "-_"
        )
        download = request.query_params.get("download") == "1"
        return _pdf_response(
            content,
            f"kiut-certificate-{reference or pk}.pdf",
            download=download,
        )


class SampleCertificatePdfView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "certificate_sample"

    def get(self, request, certificate_type: str):
        position = None
        raw_position = request.query_params.get("position")
        if raw_position is not None:
            try:
                position = int(raw_position)
            except (TypeError, ValueError):
                raise ApiError("VALIDATION_ERROR", "Position must be 1, 2 or 3.", 400)
            if position not in (1, 2, 3):
                raise ApiError("VALIDATION_ERROR", "Position must be 1, 2 or 3.", 400)
        content = services.sample_certificate_pdf(certificate_type, position=position)
        normalized = certificate_type.lower().replace("_participation", "").replace("_attendance", "")
        download = request.query_params.get("download") == "1"
        return _pdf_response(
            content,
            f"kiut-certificate-sample-{normalized}.pdf",
            download=download,
        )


class PublicCertificateVerificationView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_certificate_verify"

    def get(self, request, reference: str):
        return Response(services.public_verification_payload(reference))
