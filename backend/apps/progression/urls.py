from django.urls import path

from apps.progression import views

urlpatterns = [
    path(
        "admin/progression/adjustments/",
        views.AdminProgressionAdjustmentView.as_view(),
        name="admin-progression-adjustments",
    ),
]
