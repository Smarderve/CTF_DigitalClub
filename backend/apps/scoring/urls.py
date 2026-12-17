from django.urls import path

from apps.scoring import views

urlpatterns = [
    path("admin/leaderboard/", views.AdminLeaderboardView.as_view(), name="admin-leaderboard"),
    path("admin/leaderboard/reconcile/", views.AdminReconcileView.as_view(), name="admin-leaderboard-reconcile"),
    path("admin/score-adjustments/", views.AdminAdjustmentListCreateView.as_view(), name="admin-score-adjustments"),
    path("admin/score-adjustments/<int:pk>/approve/", views.AdminAdjustmentApproveView.as_view(), name="admin-score-adjustment-approve"),
    path("admin/score-adjustments/<int:pk>/reject/", views.AdminAdjustmentRejectView.as_view(), name="admin-score-adjustment-reject"),
    path("admin/challenges/<int:pk>/revalue/", views.AdminRevalueChallengeView.as_view(), name="admin-challenge-revalue"),
]
