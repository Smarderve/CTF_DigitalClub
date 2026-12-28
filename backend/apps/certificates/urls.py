from django.urls import path

from apps.certificates import views

urlpatterns = [
    path("certificates/", views.MyCertificatesView.as_view(), name="my-certificates"),
    path(
        "certificates/sample/<str:certificate_type>/pdf/",
        views.SampleCertificatePdfView.as_view(),
        name="sample-certificate-pdf",
    ),
    path(
        "certificates/verify/<str:reference>/",
        views.PublicCertificateVerificationView.as_view(),
        name="public-certificate-verification",
    ),
    path("certificates/<int:pk>/", views.MyCertificateDetailView.as_view(), name="my-certificate-detail"),
    path("certificates/<int:pk>/pdf/", views.MyCertificatePdfView.as_view(), name="my-certificate-pdf"),
]
