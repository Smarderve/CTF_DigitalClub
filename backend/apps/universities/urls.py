from django.urls import path

from apps.universities import views

urlpatterns = [
    path("universities/", views.UniversityListView.as_view(), name="universities-list"),
    path("admin/universities/", views.AdminUniversityListCreateView.as_view(), name="admin-universities"),
    path("admin/universities/<int:pk>/", views.AdminUniversityDetailView.as_view(), name="admin-university-detail"),
    path("admin/universities/<int:pk>/statistics/", views.AdminUniversityStatisticsView.as_view(), name="admin-university-statistics"),
    path("admin/universities/<int:pk>/allocations/", views.AdminUniversityAllocationsView.as_view(), name="admin-university-allocations"),
    path("admin/events/<int:event_id>/allocations/", views.AdminEventAllocationListView.as_view(), name="admin-event-allocations"),
    path("admin/events/<int:event_id>/allocations/<int:university_id>/", views.AdminEventAllocationUpdateView.as_view(), name="admin-event-allocation-update"),
]
