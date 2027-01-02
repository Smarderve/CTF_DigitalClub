from django.urls import path

from apps.accounts import views

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("auth/session/", views.SessionView.as_view(), name="auth-session"),
    path("auth/register/", views.RegisterView.as_view(), name="auth-register"),
    path("auth/username-available/", views.UsernameAvailabilityView.as_view(), name="auth-username-available"),
    path("auth/preferences/", views.AccountPreferencesView.as_view(), name="auth-preferences"),
    path("auth/profile/", views.ProfileView.as_view(), name="auth-profile"),
    path("auth/profile/username-available/", views.ProfileUsernameAvailabilityView.as_view(), name="auth-profile-username-available"),
    path("auth/profile/photo/", views.ProfilePhotoView.as_view(), name="auth-profile-photo"),
    path("auth/avatar/<int:user_id>/", views.AvatarView.as_view(), name="auth-avatar"),
    path("auth/participants/search/", views.ParticipantSearchView.as_view(), name="auth-participants-search"),
    path("auth/participants/<str:username>/", views.PublicParticipantProfileView.as_view(), name="auth-participant-profile"),
    path("auth/login/", views.LoginView.as_view(), name="auth-login"),
    path("auth/logout/", views.LogoutView.as_view(), name="auth-logout"),
    path("auth/password/change/", views.PasswordChangeView.as_view(), name="auth-password-change"),
    path("auth/password/forgot/", views.PasswordForgotView.as_view(), name="auth-password-forgot"),
    path("auth/password/reset/", views.PasswordResetView.as_view(), name="auth-password-reset"),
    path("auth/email/verify/request/", views.EmailVerificationRequestView.as_view(), name="auth-email-verify-request"),
    path("auth/email/verify/confirm/", views.EmailVerificationConfirmView.as_view(), name="auth-email-verify-confirm"),
    path("auth/account/deactivate/", views.AccountDeactivateView.as_view(), name="auth-account-deactivate"),
    path("auth/account/delete/", views.AccountDeleteView.as_view(), name="auth-account-delete"),
    path("auth/mfa/recovery-codes/", views.MfaRecoveryCodesView.as_view(), name="auth-mfa-recovery-codes"),
    path("auth/mfa/verify/", views.MfaVerifyView.as_view(), name="auth-mfa-verify"),
    path("auth/mfa/enroll/", views.MfaEnrollView.as_view(), name="auth-mfa-enroll"),
    path("auth/mfa/enroll/confirm/", views.MfaEnrollConfirmView.as_view(), name="auth-mfa-enroll-confirm"),
]
