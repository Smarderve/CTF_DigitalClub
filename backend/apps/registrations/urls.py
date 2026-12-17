from django.urls import path

from apps.registrations import views

urlpatterns = [
    path("events/<slug:slug>/registration-options/", views.RegistrationOptionsView.as_view(), name="event-registration-options"),
    path("dashboard/", views.DashboardView.as_view(), name="participant-dashboard"),
    path("onboarding/complete/", views.OnboardingCompleteView.as_view(), name="onboarding-complete"),
    path("onboarding/replay/", views.OnboardingReplayView.as_view(), name="onboarding-replay"),
    path("competition/public/", views.PublicCompetitionView.as_view(), name="competition-public"),
    path("competition/challenges/", views.ChallengesView.as_view(), name="competition-challenges"),
    path("competition/challenges/<int:pk>/", views.ChallengeDetailView.as_view(), name="competition-challenge-detail"),
    path("competition/challenges/<int:pk>/attachments/", views.ChallengeAttachmentListView.as_view(), name="competition-challenge-attachments"),
    path("competition/hints/", views.HintListView.as_view(), name="competition-hints"),
    path("competition/challenges/<int:pk>/hints/", views.HintListView.as_view(), name="competition-challenge-hints"),
    path("competition/submissions/", views.SubmissionCreateView.as_view(), name="competition-submissions"),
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
