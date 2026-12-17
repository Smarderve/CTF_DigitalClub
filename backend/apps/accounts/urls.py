from django.urls import path

from apps.accounts import views

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("auth/session/", views.SessionView.as_view(), name="auth-session"),
    path("auth/register/", views.RegisterView.as_view(), name="auth-register"),
    path("auth/username-available/", views.UsernameAvailabilityView.as_view(), name="auth-username-available"),
    path("auth/preferences/", views.AccountPreferencesView.as_view(), name="auth-preferences"),
    path("auth/login/", views.LoginView.as_view(), name="auth-login"),
    path("auth/logout/", views.LogoutView.as_view(), name="auth-logout"),
    path("auth/password/change/", views.PasswordChangeView.as_view(), name="auth-password-change"),
    path("auth/mfa/verify/", views.MfaVerifyView.as_view(), name="auth-mfa-verify"),
    path("auth/mfa/enroll/", views.MfaEnrollView.as_view(), name="auth-mfa-enroll"),
    path("auth/mfa/enroll/confirm/", views.MfaEnrollConfirmView.as_view(), name="auth-mfa-enroll-confirm"),
]
