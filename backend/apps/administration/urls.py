from django.urls import path

from apps.administration import views

urlpatterns = [
    path("admin/overview/", views.AdminOverviewView.as_view(), name="admin-overview"),
    path("admin/roles/", views.RolesView.as_view(), name="admin-roles"),
    path("admin/roles/assign/", views.GrantAccessView.as_view(), name="admin-roles-assign"),
    path("admin/roles/revoke/", views.RevokeAccessView.as_view(), name="admin-roles-revoke"),
]
