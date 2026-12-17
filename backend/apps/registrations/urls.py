from django.urls import path

from apps.registrations import views

urlpatterns = [
    path("registrations/", views.RegistrationCreateView.as_view(), name="registrations-create"),
    path("me/registrations/", views.MyRegistrationsView.as_view(), name="me-registrations"),
    path("registrations/<int:pk>/", views.RegistrationDetailView.as_view(), name="registration-detail"),
    path("registrations/<int:pk>/cancel/", views.RegistrationCancelView.as_view(), name="registration-cancel"),
    path("admin/registrations/", views.AdminRegistrationListView.as_view(), name="admin-registrations"),
    path("admin/registrations/<int:pk>/", views.AdminRegistrationDetailView.as_view(), name="admin-registration-detail"),
    path(
        "admin/registrations/<int:pk>/verification/",
        views.AdminRegistrationVerificationView.as_view(),
        name="admin-registration-verification",
    ),
    path(
        "admin/registrations/<int:pk>/decision/",
        views.AdminRegistrationDecisionView.as_view(),
        name="admin-registration-decision",
    ),
    path(
        "admin/registrations/<int:pk>/extend/",
        views.AdminRegistrationExtendView.as_view(),
        name="admin-registration-extend",
    ),
]
