from django.urls import path

from apps.registrations import views

urlpatterns = [
    path("registration-options/", views.ConfiguredRegistrationOptionsView.as_view(), name="configured-registration-options"),
    path("events/<slug:slug>/registration-options/", views.RegistrationOptionsView.as_view(), name="event-registration-options"),
    path("dashboard/", views.DashboardView.as_view(), name="participant-dashboard"),
    path("events/<slug:slug>/workspace/", views.CompetitionWorkspaceView.as_view(), name="competition-workspace"),
    path("onboarding/complete/", views.OnboardingCompleteView.as_view(), name="onboarding-complete"),
    path("onboarding/replay/", views.OnboardingReplayView.as_view(), name="onboarding-replay"),
    path("onboarding/tour/", views.OnboardingTourStateView.as_view(), name="onboarding-tour"),
    path("competition/public/", views.PublicCompetitionView.as_view(), name="competition-public"),
    path("competition/leaderboard/", views.ParticipantLeaderboardView.as_view(), name="competition-leaderboard"),
    path(
        "competition/challenges/<int:pk>/results/",
        views.ParticipantChallengeResultsView.as_view(),
        name="competition-challenge-results",
    ),
    path("registrations/", views.RegistrationCreateView.as_view(), name="registrations-create"),
    path("me/registrations/", views.MyRegistrationsView.as_view(), name="me-registrations"),
    path("registrations/<int:pk>/", views.RegistrationDetailView.as_view(), name="registration-detail"),
    path("registrations/<int:pk>/cancel/", views.RegistrationCancelView.as_view(), name="registration-cancel"),
    path("admin/registrations/", views.AdminRegistrationListView.as_view(), name="admin-registrations"),
    path("admin/registrations/<int:pk>/", views.AdminRegistrationDetailView.as_view(), name="admin-registration-detail"),
    path("admin/registrations/<int:pk>/document/", views.AdminRegistrationDocumentView.as_view(), name="admin-registration-document"),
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
