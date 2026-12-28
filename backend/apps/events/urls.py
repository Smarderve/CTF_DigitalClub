from django.urls import path

from apps.events import views

urlpatterns = [
    path("events/", views.EventPublicListView.as_view(), name="events-public-list"),
    path("events/<slug:slug>/", views.EventPublicDetailView.as_view(), name="events-public-detail"),
    path("events/<slug:slug>/availability/", views.EventAvailabilityView.as_view(), name="events-availability"),
    path("admin/events/", views.AdminEventListCreateView.as_view(), name="admin-events"),
    path("admin/events/<int:pk>/", views.AdminEventDetailView.as_view(), name="admin-event-detail"),
    path("admin/events/<int:pk>/transitions/", views.AdminEventTransitionView.as_view(), name="admin-event-transition"),
    path("admin/events/<int:pk>/statistics/", views.AdminEventStatisticsView.as_view(), name="admin-event-statistics"),
    path("admin/events/<int:pk>/scoreboard-freeze/", views.AdminEventScoreboardFreezeView.as_view(), name="admin-event-freeze"),
    path("admin/events/<int:pk>/publish-results/", views.AdminEventPublishResultsView.as_view(), name="admin-event-publish-results"),
    path("admin/events/<int:pk>/process-notifications/", views.AdminEventProcessNotificationsView.as_view(), name="admin-event-process-notifications"),
]
