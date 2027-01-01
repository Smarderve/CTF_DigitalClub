from django.urls import path

from apps.administration import views

urlpatterns = [
    path("admin/overview/", views.AdminOverviewView.as_view(), name="admin-overview"),
    path("admin/dashboard/", views.AdminDashboardView.as_view(), name="admin-dashboard"),
    path("admin/roles/", views.RolesView.as_view(), name="admin-roles"),
    path("admin/roles/assign/", views.GrantAccessView.as_view(), name="admin-roles-assign"),
    path("admin/roles/revoke/", views.RevokeAccessView.as_view(), name="admin-roles-revoke"),
    path("admin/administrators/", views.AdminCreateAdministratorView.as_view(), name="admin-administrators-create"),
    path("admin/users/", views.AdminUsersView.as_view(), name="admin-users"),
    path("admin/users/<int:pk>/", views.AdminUserDetailView.as_view(), name="admin-user-detail"),
    path("admin/users/<int:pk>/status/", views.AdminUserStatusView.as_view(), name="admin-user-status"),
    path("admin/users/<int:pk>/password-reset/", views.AdminUserPasswordResetView.as_view(), name="admin-user-password-reset"),
    path("admin/users/<int:pk>/sessions/", views.AdminUserSessionsView.as_view(), name="admin-user-sessions"),
    path("admin/search/", views.AdminGlobalSearchView.as_view(), name="admin-search"),
    path("admin/certificates/", views.AdminCertificatesView.as_view(), name="admin-certificates"),
    path("admin/certificates/issue/", views.AdminCertificateIssueView.as_view(), name="admin-certificate-issue"),
    path("admin/certificates/preview/", views.AdminCertificatePreviewView.as_view(), name="admin-certificate-preview"),
    path("admin/certificates/<int:pk>/revoke/", views.AdminCertificateRevokeView.as_view(), name="admin-certificate-revoke"),
    path("admin/reports/", views.AdminReportsView.as_view(), name="admin-reports"),
    path("admin/reports/export/", views.AdminReportExportView.as_view(), name="admin-report-export"),
    path("admin/settings/", views.AdminSettingsView.as_view(), name="admin-settings"),
    path("admin/audit/", views.AdminAuditView.as_view(), name="admin-audit"),
]
