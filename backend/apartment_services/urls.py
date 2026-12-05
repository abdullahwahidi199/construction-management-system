from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ApartmentServiceSettingViewSet,
    ServiceChargeViewSet,
    ServicePaymentViewSet,
)


from .expense_views import ServiceExpenseCategoryViewSet, ServiceExpenseViewSet

router = DefaultRouter()
router.register("expense-categories", ServiceExpenseCategoryViewSet, basename="service-expense-category")
router.register("expenses", ServiceExpenseViewSet, basename="service-expense")
router.register("settings", ApartmentServiceSettingViewSet, basename="service-setting")
router.register("charges", ServiceChargeViewSet, basename="service-charge")
router.register("payments", ServicePaymentViewSet, basename="service-payment")

urlpatterns = [path("", include(router.urls))]
