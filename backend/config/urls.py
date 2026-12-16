from django.urls import include, path

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.universities.urls")),
    path("api/v1/", include("apps.administration.urls")),
    path("api/v1/", include("apps.audit.urls")),
]
