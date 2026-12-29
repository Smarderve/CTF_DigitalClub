from django.http import HttpResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.roles import PermissionCode
from apps.tickets import admin_services, services
from apps.tickets.models import Ticket, TicketCorrectionRequest
from common.exceptions import ApiError
from common.permissions import SessionAccount, SecureAPIView, require_any_permission, require_permission


class MyTicketsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        state = services.ticket_eligibility(request.user)
        eligibility = state["eligibility"]
        if not eligibility["ticket_eligible"]:
            return Response({"results": [], "count": 0, "eligibility": eligibility, "message": state["message"]})
        ticket = services.ensure_user_ticket(request.user)
        registration = state["registration"]
        history = Ticket.objects.filter(user=request.user, registration=registration).select_related("event")
        return Response(
            {
                "results": [
                    services.ticket_payload(item, reveal_token=(ticket is not None and item.pk == ticket.pk and item.status == Ticket.Status.ACTIVE))
                    for item in history
                ],
                "count": history.count(),
                "eligibility": eligibility,
                "message": "" if ticket is not None else "Your ticket is not active.",
            }
        )


class MyTicketDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        ticket = Ticket.objects.select_related("event", "user", "registration__university").filter(pk=pk, user=request.user).first()
        if ticket is None:
            raise ApiError("NOT_FOUND", "Ticket not found.", 404)
        state = services.ticket_eligibility(request.user)
        if not state["eligibility"]["ticket_eligible"]:
            raise ApiError("NOT_ELIGIBLE", state["message"] or "This ticket is not available.", 403)
        if ticket.registration_id != state["registration"].pk:
            raise ApiError("NOT_FOUND", "Ticket not found.", 404)
        return Response(services.ticket_payload(ticket, reveal_token=(ticket.status == Ticket.Status.ACTIVE)))


class MyTicketQrView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        ticket = Ticket.objects.select_related("event", "user", "registration__university").filter(pk=pk, user=request.user).first()
        if ticket is None:
            raise ApiError("NOT_FOUND", "Ticket not found.", 404)
        state = services.ticket_eligibility(request.user)
        if not state["eligibility"]["ticket_eligible"] or ticket.registration_id != state["registration"].pk:
            raise ApiError("NOT_ELIGIBLE", state["message"] or "This ticket is not available.", 403)
        if ticket.status != Ticket.Status.ACTIVE:
            raise ApiError("TICKET_NOT_ACTIVE", "Only an active ticket has a downloadable QR code.", 409)
        content = services.qr_png_bytes(services._token_for(ticket))
        response = HttpResponse(content, content_type="image/png")
        response["Content-Disposition"] = f'attachment; filename="ticket-{services.ticket_reference(ticket)}-qr.png"'
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class AdminTicketListView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.TICKET_MANAGE)]

    def get(self, request):
        qs = Ticket.objects.select_related("event", "registration__university", "user")
        event_id = request.query_params.get("event")
        if event_id:
            qs = qs.filter(event_id=event_id) if str(event_id).isdigit() else qs.filter(event__slug=event_id)
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        query = (request.query_params.get("query") or "").strip()
        if query:
            from django.db.models import Q

            condition = (
                Q(user__username__icontains=query)
                | Q(user__email__icontains=query)
                | Q(user__full_name__icontains=query)
                | Q(registration__registration_number_normalized__icontains=query.upper())
            )
            if query.upper().startswith("TKT-") and query[4:].isdigit():
                condition |= Q(pk=int(query[4:]))
            elif query.isdigit():
                condition |= Q(pk=int(query))
            qs = qs.filter(condition)
        return Response({"results": [services.staff_ticket_payload(item) for item in qs[:200]]})


class AdminTicketStatsView(SecureAPIView):
    permission_classes = [require_any_permission(PermissionCode.TICKET_MANAGE, PermissionCode.CHECKIN_PERFORM)]

    def get(self, request):
        return Response(admin_services.admin_ticket_stats())


class AdminTicketReissueView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.TICKET_MANAGE)]

    def post(self, request):
        try:
            registration_id = int(request.data.get("registration_id"))
        except (TypeError, ValueError):
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"registration_id": ["Enter a registration id."]}})
        replacement = services.reissue_ticket(request.user, registration_id, request=request)
        replacement = Ticket.objects.select_related("event", "registration__university", "user").get(pk=replacement.pk)
        return Response(services.staff_ticket_payload(replacement), status=status.HTTP_201_CREATED)


class AdminTicketCorrectionRequestView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.TICKET_MANAGE)]

    def get(self, request):
        qs = TicketCorrectionRequest.objects.select_related("ticket", "event")
        return Response({"results": [services.correction_payload(item) for item in qs[:200]]})

    def post(self, request):
        try:
            ticket_id = int(request.data.get("ticket_id"))
        except (TypeError, ValueError):
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"ticket_id": ["Enter a ticket id."]}})
        item = services.request_checkin_correction(request.user, ticket_id, reason=request.data.get("reason", ""), request=request)
        return Response(services.correction_payload(item), status=status.HTTP_201_CREATED)


class AdminTicketCorrectionApproveView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.TICKET_MANAGE)]

    def post(self, request, pk: int):
        item = services.approve_checkin_correction(request.user, pk, request=request)
        return Response(services.correction_payload(item))


class AdminCheckInListView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHECKIN_PERFORM)]

    def get(self, request):
        return Response(admin_services.admin_checkin_payload(request.query_params))


class AdminCheckInDetailView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHECKIN_PERFORM)]

    def get(self, request, pk: int):
        return Response(admin_services.get_checkin_detail(request.user, pk))


class AdminCheckInReverseView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHECKIN_PERFORM)]

    def post(self, request, pk: int):
        item = admin_services.reverse_checkin(request.user, pk, reason=request.data.get("reason", ""), request=request)
        item = item.__class__.objects.select_related(
            "ticket", "ticket__event", "ticket__user", "ticket__registration__university",
            "ticket__user__university", "registration", "operator", "reversed_by", "user",
        ).get(pk=item.pk)
        return Response(admin_services.checkin_payload(item, include_qr=True))


class CheckInView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHECKIN_PERFORM)]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "ticket_checkin"

    def post(self, request):
        result = services.check_in_ticket(
            request.user,
            token=request.data.get("token"),
            ticket_id=request.data.get("ticket_id"),
            event_id=request.data.get("event_id"),
            method=request.data.get("method", "QR"),
            notes=request.data.get("notes", ""),
            request=request,
        )
        return Response(result)


class CheckInLookupView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHECKIN_PERFORM)]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "ticket_lookup"

    def get(self, request):
        results = services.lookup_tickets(request.user, request.query_params.get("query", ""))
        return Response({"results": results, "count": len(results)})
