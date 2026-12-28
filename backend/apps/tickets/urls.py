from django.urls import path

from apps.tickets import views

urlpatterns = [
    path("tickets/", views.MyTicketsView.as_view(), name="my-tickets"),
    path("tickets/<int:pk>/", views.MyTicketDetailView.as_view(), name="my-ticket-detail"),
    path("tickets/<int:pk>/qr.png", views.MyTicketQrView.as_view(), name="my-ticket-qr"),
    path("admin/tickets/", views.AdminTicketListView.as_view(), name="admin-tickets"),
    path("admin/tickets/reissue/", views.AdminTicketReissueView.as_view(), name="admin-ticket-reissue"),
    path("admin/tickets/corrections/", views.AdminTicketCorrectionRequestView.as_view(), name="admin-ticket-corrections"),
    path("admin/tickets/corrections/<int:pk>/approve/", views.AdminTicketCorrectionApproveView.as_view(), name="admin-ticket-correction-approve"),
    path("admin/checkins/", views.AdminCheckInListView.as_view(), name="admin-checkins"),
    path("admin/checkins/<int:pk>/reverse/", views.AdminCheckInReverseView.as_view(), name="admin-checkin-reverse"),
    path("checkin/", views.CheckInView.as_view(), name="checkin"),
    path("checkin/lookup/", views.CheckInLookupView.as_view(), name="checkin-lookup"),
]
