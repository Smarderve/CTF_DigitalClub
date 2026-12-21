from django.urls import path

from apps.certificates import views

urlpatterns = [
    path("certificates/", views.MyCertificatesView.as_view(), name="my-certificates"),
    path("certificates/<int:pk>/", views.MyCertificateDetailView.as_view(), name="my-certificate-detail"),
]
