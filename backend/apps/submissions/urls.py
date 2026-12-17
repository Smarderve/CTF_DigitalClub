from django.urls import path

from apps.submissions import views

urlpatterns = [
    path("competition/submissions/", views.SubmissionListCreateView.as_view(), name="competition-submissions"),
]
