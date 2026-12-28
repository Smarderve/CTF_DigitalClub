from django.urls import path

from apps.announcements import views

urlpatterns = [
    path("events/<slug:slug>/announcements/", views.PublicEventAnnouncementsView.as_view(), name="event-announcements"),
    path("announcements/<int:pk>/", views.PublicAnnouncementDetailView.as_view(), name="announcement-detail"),
    path("my/announcements/", views.ParticipantAnnouncementsView.as_view(), name="my-announcements"),
    path("admin/announcements/", views.AdminAnnouncementListCreateView.as_view(), name="admin-announcements"),
    path("admin/announcements/preview/", views.AdminAnnouncementPreviewView.as_view(), name="admin-announcement-preview"),
    path("admin/announcement-recipients/", views.AdminAnnouncementRecipientsView.as_view(), name="admin-announcement-recipients"),
    path("admin/announcements/<int:pk>/", views.AdminAnnouncementDetailView.as_view(), name="admin-announcement-detail"),
    path("admin/announcements/<int:pk>/publish/", views.AdminAnnouncementPublishView.as_view(), name="admin-announcement-publish"),
]
