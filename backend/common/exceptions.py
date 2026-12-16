import uuid

from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler


class ApiError(exceptions.APIException):
    """Typed API error rendered in the project error envelope."""

    def __init__(self, code: str, message: str, status_code: int = 400, details=None, headers=None):
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}
        self.headers = headers or {}
        super().__init__(detail=message)


def _request_id(request) -> str:
    value = getattr(request, "request_id", None)
    if not value:
        value = uuid.uuid4().hex
        try:
            request.request_id = value
        except Exception:
            pass
    return value


def error_response(code: str, message: str, status_code: int, request, details=None) -> Response:
    return Response(
        {
            "error": {
                "code": code,
                "message": message,
                "details": details or {},
                "request_id": _request_id(request),
            }
        },
        status=status_code,
    )


def api_exception_handler(exc, context):
    request = context.get("request")
    headers = {}

    if isinstance(exc, ApiError):
        response = error_response(exc.code, exc.message, exc.status_code, request, exc.details)
        if getattr(exc, "headers", None):
            for key, value in exc.headers.items():
                response.headers[key] = value
        return response

    if isinstance(exc, exceptions.ValidationError):
        detail = exc.detail
        if isinstance(detail, dict):
            details = {"fields": {k: _flatten_messages(v) for k, v in detail.items()}}
            message = "Some fields are invalid."
        else:
            details = {"messages": _flatten_messages(detail)}
            message = "The request is invalid."
        return error_response("VALIDATION_ERROR", message, status.HTTP_400_BAD_REQUEST, request, details)

    if isinstance(exc, exceptions.NotAuthenticated):
        return error_response(
            "NOT_AUTHENTICATED",
            "Authentication credentials were not provided or the session has expired.",
            status.HTTP_401_UNAUTHORIZED,
            request,
        )

    if isinstance(exc, exceptions.AuthenticationFailed):
        return error_response(
            "INVALID_CREDENTIALS",
            "Authentication failed.",
            status.HTTP_401_UNAUTHORIZED,
            request,
        )

    if isinstance(exc, exceptions.PermissionDenied):
        return error_response(
            "FORBIDDEN",
            "You do not have permission to perform this action.",
            status.HTTP_403_FORBIDDEN,
            request,
        )

    if isinstance(exc, (exceptions.NotFound, Http404)):
        return error_response("NOT_FOUND", "Resource not found.", status.HTTP_404_NOT_FOUND, request)

    if isinstance(exc, exceptions.MethodNotAllowed):
        return error_response(
            "METHOD_NOT_ALLOWED",
            "Method not allowed.",
            status.HTTP_405_METHOD_NOT_ALLOWED,
            request,
        )

    if isinstance(exc, exceptions.Throttled):
        headers["Retry-After"] = str(exc.wait or 60)
        response = error_response(
            "RATE_LIMITED",
            "Too many requests. Try again later.",
            status.HTTP_429_TOO_MANY_REQUESTS,
            request,
        )
        response.headers.update(headers)
        return response

    # Let DRF handle anything else it knows; unknown server errors become 500.
    response = exception_handler(exc, context)
    if response is None:
        return None
    code = "ERROR"
    detail = response.data
    if isinstance(detail, dict) and "detail" in detail:
        detail = {"messages": [str(detail["detail"])]}
    return error_response(code, "The request could not be completed.", response.status_code, request, detail)


def _flatten_messages(value):
    if isinstance(value, list):
        out = []
        for item in value:
            if isinstance(item, (list, dict)):
                out.extend(_flatten_messages(item))
            else:
                out.append(str(item))
        return out
    if isinstance(value, dict):
        return {k: _flatten_messages(v) for k, v in value.items()}
    return [str(value)]
