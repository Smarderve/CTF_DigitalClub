from django.urls import path

from apps.audit.views import AuditLogListView

urlpatterns = [
    path("admin/audit/", AuditLogListView.as_view(), name="admin-audit"),
]
