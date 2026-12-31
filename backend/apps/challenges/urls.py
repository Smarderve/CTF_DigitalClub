from django.urls import path

from apps.challenges import views

urlpatterns = [
    path("events/<slug:slug>/challenges/", views.PublicChallengeMetadataView.as_view(), name="event-challenge-metadata"),
    path("competition/challenges/", views.ChallengesView.as_view(), name="competition-challenges"),
    path("competition/challenge-categories/", views.ChallengeCategoryListView.as_view(), name="competition-challenge-categories"),
    path("competition/challenges/<int:pk>/", views.ChallengeDetailView.as_view(), name="competition-challenge-detail"),
    path("competition/challenges/<int:pk>/timer/", views.ChallengeTimerView.as_view(), name="competition-challenge-timer"),
    path("competition/challenges/<int:pk>/attachments/", views.ChallengeAttachmentListView.as_view(), name="competition-challenge-attachments"),
    path("competition/challenges/<int:pk>/attachments/<int:attachment_pk>/", views.AttachmentDownloadView.as_view(), name="competition-attachment-download"),
    path("competition/challenges/<int:pk>/start/", views.ChallengeStartView.as_view(), name="competition-challenge-start"),
    path("competition/challenges/<int:pk>/hints/", views.HintListView.as_view(), name="competition-challenge-hints"),
    path("competition/challenges/<int:pk>/hints/<int:hint_pk>/", views.HintUnlockView.as_view(), name="competition-hint-unlock"),
    path("competition/hints/", views.HintListView.as_view(), name="competition-hints"),
    path("admin/challenge-categories/", views.AdminChallengeCategoriesView.as_view(), name="admin-challenge-categories"),
    path("admin/challenges/", views.AdminChallengeListCreateView.as_view(), name="admin-challenges"),
    path("admin/challenges/bulk-publish/", views.AdminChallengeBulkPublishView.as_view(), name="admin-challenges-bulk-publish"),
    path("admin/challenges/history/", views.AdminChallengeHistoryView.as_view(), name="admin-challenge-history"),
    path("admin/challenges/<int:pk>/", views.AdminChallengeDetailView.as_view(), name="admin-challenge-detail"),
    path("admin/challenges/<int:pk>/lock/", views.AdminChallengeLockView.as_view(), name="admin-challenge-lock"),
    path("admin/challenges/<int:pk>/block/", views.AdminChallengeBlockView.as_view(), name="admin-challenge-block"),
    path("admin/challenges/<int:pk>/unblock/", views.AdminChallengeUnblockView.as_view(), name="admin-challenge-unblock"),
    path("admin/challenges/<int:pk>/repair/", views.AdminChallengeRepairView.as_view(), name="admin-challenge-repair"),
    path("admin/challenges/<int:pk>/replace/", views.AdminChallengeReplaceView.as_view(), name="admin-challenge-replace"),
    path("admin/challenges/<int:pk>/activity/", views.AdminChallengeActivityView.as_view(), name="admin-challenge-activity"),
    path("admin/challenges/<int:pk>/attachments/", views.AdminChallengeAttachmentView.as_view(), name="admin-challenge-attachments"),
    path("admin/challenges/<int:pk>/attachments/<int:attachment_pk>/", views.AdminChallengeAttachmentDeleteView.as_view(), name="admin-challenge-attachment-delete"),
    path("admin/challenges/<int:pk>/flag/", views.AdminChallengeFlagView.as_view(), name="admin-challenge-flag"),
    path("admin/challenges/<int:pk>/hints/", views.AdminHintListCreateView.as_view(), name="admin-challenge-hints"),
    path("admin/challenges/<int:pk>/hints/<int:hint_pk>/", views.AdminHintDetailView.as_view(), name="admin-challenge-hint-detail"),
]
