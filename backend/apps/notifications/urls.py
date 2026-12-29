from django.urls import path

from apps.notifications import views

urlpatterns = [
    path("notifications/", views.NotificationListView.as_view(), name="notifications-list"),
    path("notifications/count/", views.NotificationCountView.as_view(), name="notifications-count"),
    path("notifications/read-all/", views.NotificationReadAllView.as_view(), name="notifications-read-all"),
    path("notifications/settings/", views.NotificationSettingsView.as_view(), name="notifications-settings"),
    path("notifications/stream/", views.NotificationStreamView.as_view(), name="notifications-stream"),
    path("notifications/<int:pk>/", views.NotificationDetailView.as_view(), name="notifications-detail"),
    path("notifications/<int:pk>/read/", views.NotificationReadView.as_view(), name="notifications-read"),
]
