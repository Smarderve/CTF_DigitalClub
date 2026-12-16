from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.universities.models import University
from common.permissions import SecureAPIView


class UniversityListView(SecureAPIView):
    permission_classes = [AllowAny]

    def get(self, request):
        universities = University.objects.filter(active=True).order_by("name")
        return Response(
            {
                "results": [
                    {
                        "id": university.pk,
                        "name": university.name,
                        "short_name": university.short_name,
                        "type": university.type,
                    }
                    for university in universities
                ]
            }
        )
