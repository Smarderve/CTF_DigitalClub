from django.urls import path

from apps.audit import views

urlpatterns = [
    path("admin/audit/", views.AuditLogListView.as_view(), name="admin-audit"),
    path("admin/retention/run/", views.RetentionRunView.as_view(), name="admin-retention-run"),
    path("admin/retention/holds/", views.RetentionHoldListCreateView.as_view(), name="admin-retention-holds"),
    path("admin/retention/holds/<int:pk>/close/", views.RetentionHoldCloseView.as_view(), name="admin-retention-hold-close"),
    path("admin/events/<int:pk>/sanitized-export/", views.SanitizedEventExportView.as_view(), name="admin-event-sanitized-export"),
]
