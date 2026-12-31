from django.shortcuts import get_object_or_404, render

# Create your views here.
from decimal import Decimal

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import IsAuthenticated
from django_filters.rest_framework import DjangoFilterBackend
from django.db.models import Sum, Count, Prefetch

from .models import (
    Subcontractor,
    Contract,
    ContractDocument,
    ContractPayment,
    ContractVariation,
    ContractStatusChoices,
    ContractInvoiceDocument,
    ContractInvoice
)
from .serializers import (
    SubcontractorListSerializer,
    SubcontractorDetailSerializer,
    ContractListSerializer,
    ContractDetailSerializer,
    ContractWriteSerializer,
    ContractDocumentSerializer,
    ContractDocumentCreateSerializer,
    ContractPaymentSerializer,
    ContractPaymentCreateSerializer,
    ContractFinancialTimelineItemSerializer,
    ContractVariationSerializer,
    ContractVariationCreateSerializer,
    FinancialSummarySerializer,
    SubcontractorFinancialSummarySerializer,
    ContractInvoiceSerializer,
    ContractInvoiceDetailsSerializer,
    ContractInvoiceDocumentSerializer,
    ContractInvoiceDocumentCreateSerializer,
)
from .filters import (
    SubcontractorFilter,
    ContractFilter,
    ContractPaymentFilter,
    ContractVariationFilter,
)
from .permissions import IsAdminOrReadOnly
from .pagination import StandardPagination
from .services import ContractService
from accounts.permissions import RBACPermission
from reports.branding import build_pdf_branding_elements, draw_pdf_branding_footer
from reports.pdf_utils import fit_col_widths, safe_paragraph
from common.calendar_utils import get_module_calendar, parse_calendar_date


# ──────────────────────────────────────────────
# Subcontractor ViewSet
# ──────────────────────────────────────────────

class SubcontractorViewSet(viewsets.ModelViewSet):
    """
    CRUD + soft-delete + nested contract list + financial summary.
    """
    queryset = Subcontractor.objects.all()
    permission_classes  = [RBACPermission]
    rbac_resource       = "subcontractors"
    pagination_class    = StandardPagination
    filter_backends     = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_class     = SubcontractorFilter
    search_fields       = ['name', 'contact_person', 'specialization']
    ordering_fields     = ['name', 'specialization', 'created_at']
    ordering            = ['name']

    def get_serializer_class(self):
        if self.action == 'list':
            return SubcontractorListSerializer
        return SubcontractorDetailSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == 'list':
            # annotate contract count to avoid N+1
            qs = qs.annotate(_contract_count=Count('contracts'))
        elif self.action == 'retrieve':
            qs = qs.prefetch_related(
                Prefetch('contracts', queryset=Contract.objects.select_related('project')),
            )
        return qs

    def perform_destroy(self, instance):
        """Soft delete instead of real deletion."""
        instance.soft_delete()

    # ── custom actions ─────────────────────────

    @action(detail=True, methods=['get'])
    def contracts(self, request, pk=None):
        """List all contracts for this subcontractor."""
        subcontractor = self.get_object()
        qs = (
            Contract.objects.filter(subcontractor=subcontractor)
            .select_related('project', 'subcontractor')
            .with_retention_invoice_total()
        )

        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = ContractListSerializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = ContractListSerializer(qs, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['get'])
    def financial_summary(self, request, pk=None):
        subcontractor = self.get_object()
        summary = ContractService.get_subcontractor_financial_summary(subcontractor)

        return Response(summary)


# ──────────────────────────────────────────────
# Contract ViewSet
# ──────────────────────────────────────────────

class ContractViewSet(viewsets.ModelViewSet):
    """
    CRUD + nested payments / variations / documents + financial summary.
    """
    queryset = Contract.objects.all()
    permission_classes  = [RBACPermission]
    rbac_resource       = "contracts"
    rbac_action_permissions = {
        "financial_summary": ("contracts.view", "contracts.view_assigned"),
        "financial_timeline": ("contracts.view", "contracts.view_assigned"),
        "payments": {
            "GET": ("contract_payments.view",),
            "POST": ("contract_payments.create",),
        },
        "variations": {
            "GET": ("contract_variations.view",),
            "POST": ("contract_variations.create",),
        },
        "documents": {
            "GET": ("contract_documents.view",),
            "POST": ("contract_documents.create",),
        },
    }
    pagination_class    = StandardPagination
    filter_backends     = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_class     = ContractFilter
    search_fields = [
    'contract_number',
    'title',
    'scope_of_work',
    'project__name',
    'subcontractor__name',
]
    ordering_fields     = [
        'contract_value', 'start_date', 'end_date',
        'completion_percentage', 'created_at',
    ]
    ordering = ['-created_at']

    def get_serializer_class(self):
        if self.action == 'list':
            return ContractListSerializer
        if self.action in ('create', 'update', 'partial_update'):
            return ContractWriteSerializer
        return ContractDetailSerializer

    def get_queryset(self):
        qs = super().get_queryset().select_related('project', 'subcontractor')
        if self.action == 'retrieve':
            qs = qs.prefetch_related('payments', 'documents', 'variations')
        if self.action in ('list', 'retrieve', 'financial_summary', 'financial_timeline'):
            qs = qs.with_retention_invoice_total()
        return qs

    # ── custom actions ─────────────────────────

    @action(detail=True, methods=['get'])
    def financial_summary(self, request, pk=None):
        contract = self.get_object()
        summary = ContractService.get_financial_summary(contract)
        serializer = FinancialSummarySerializer(summary)
        return Response(serializer.data)

    @action(detail=True, methods=['get'], url_path='financial-timeline')
    def financial_timeline(self, request, pk=None):
        contract = get_object_or_404(self.get_queryset(), pk=pk)
        self.check_object_permissions(request, contract)
        calendar_type = get_module_calendar("contracts", request=request)
        date_from = (
            request.query_params.get("date_from")
            or request.query_params.get("start_date")
        )
        date_to = (
            request.query_params.get("date_to")
            or request.query_params.get("end_date")
        )

        try:
            parsed_from = parse_calendar_date(date_from, calendar_type) if date_from else None
            parsed_to = parse_calendar_date(date_to, calendar_type) if date_to else None
        except ValueError as exc:
            return Response({"date": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        timeline = ContractService.get_financial_timeline(
            contract,
            transaction_type=request.query_params.get("type")
            or request.query_params.get("transaction_type"),
            search=request.query_params.get("search"),
            date_from=parsed_from,
            date_to=parsed_to,
        )
        page = self.paginate_queryset(timeline["results"])
        serializer = ContractFinancialTimelineItemSerializer(
            page if page is not None else timeline["results"],
            many=True,
        )
        payload = {
            "summary": FinancialSummarySerializer(timeline["summary"]).data,
            "results": serializer.data,
        }
        if page is not None:
            return self.get_paginated_response(payload)
        return Response(payload)

    @action(detail=True, methods=['get', 'post'])
    def payments(self, request, pk=None):
        contract = self.get_object()

        if request.method == 'GET':
            qs = contract.payments.all()
            page = self.paginate_queryset(qs)
            if page is not None:
                serializer = ContractPaymentSerializer(page, many=True)
                return self.get_paginated_response(serializer.data)
            return Response(ContractPaymentSerializer(qs, many=True).data)

        # POST — create payment via service (transaction-safe)
        serializer = ContractPaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            payment = ContractService.create_payment(
                contract=contract,
                validated_data=serializer.validated_data,
            )
        except ValueError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        output = ContractPaymentSerializer(payment)
        return Response(output.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['get', 'post'])
    def variations(self, request, pk=None):
        contract = self.get_object()

        if request.method == 'GET':
            qs = contract.variations.all()
            page = self.paginate_queryset(qs)
            if page is not None:
                serializer = ContractVariationSerializer(page, many=True)
                return self.get_paginated_response(serializer.data)
            return Response(ContractVariationSerializer(qs, many=True).data)

        # POST
        serializer = ContractVariationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        variation = ContractVariation.objects.create(
            contract=contract, **serializer.validated_data,
        )
        output = ContractVariationSerializer(variation)
        return Response(output.data, status=status.HTTP_201_CREATED)

    @action(
        detail=True, methods=['get', 'post'],
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def documents(self, request, pk=None):
        contract = self.get_object()

        if request.method == 'GET':
            qs = contract.documents.all()
            page = self.paginate_queryset(qs)
            if page is not None:
                serializer = ContractDocumentSerializer(page, many=True)
                return self.get_paginated_response(serializer.data)
            return Response(ContractDocumentSerializer(qs, many=True).data)

        # POST
        serializer = ContractDocumentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        document = ContractDocument.objects.create(
            contract=contract, **serializer.validated_data,
        )
        output = ContractDocumentSerializer(document)
        return Response(output.data, status=status.HTTP_201_CREATED)


# ──────────────────────────────────────────────
# Standalone Resource ViewSets
# ──────────────────────────────────────────────

class ContractDocumentViewSet(viewsets.ModelViewSet):
    queryset = ContractDocument.objects.select_related('contract')
    permission_classes  = [RBACPermission]
    rbac_resource       = "contract_documents"
    pagination_class    = StandardPagination
    filter_backends     = [DjangoFilterBackend, filters.OrderingFilter]
    ordering_fields     = ['uploaded_at', 'title']
    ordering            = ['-uploaded_at']
    parser_classes      = [MultiPartParser, FormParser, JSONParser]

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return ContractDocumentSerializer
        return ContractDocumentSerializer


class ContractPaymentViewSet(viewsets.ModelViewSet):
    queryset = ContractPayment.objects.select_related('contract')
    permission_classes  = [RBACPermission]
    rbac_resource       = "contract_payments"
    pagination_class    = StandardPagination
    filter_backends     = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_class     = ContractPaymentFilter
    ordering_fields     = ['payment_date', 'amount', 'created_at']
    ordering            = ['-payment_date']

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return ContractPaymentSerializer
        return ContractPaymentSerializer

class ContractVariationViewSet(viewsets.ModelViewSet):
    queryset = ContractVariation.objects.select_related('contract')
    permission_classes  = [RBACPermission]
    rbac_resource       = "contract_variations"
    pagination_class    = StandardPagination
    filter_backends     = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_class     = ContractVariationFilter
    ordering_fields     = ['date', 'amount_change', 'created_at']
    ordering            = ['-date']

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return ContractVariationSerializer
        return ContractVariationSerializer

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        """Approve a variation with financial-impact validation."""
        variation = self.get_object()
        try:
            ContractService.approve_variation(variation)
        except ValueError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = ContractVariationSerializer(variation)
        return Response(serializer.data)
    

class ContractInvoiceViewSet(viewsets.ModelViewSet):
    serializer_class = ContractInvoiceSerializer
    permission_classes = [RBACPermission]
    rbac_resource = "contract_invoices"

    queryset = (
        ContractInvoice.objects
        .select_related(
            "contract",
            "contract__project",
            "contract__subcontractor",
        )
        .prefetch_related("documents")
    )

    filterset_fields = [
        "contract",
        "status",
    ]

    search_fields = [
        "invoice_number",
        "contract__contract_number",
        "contract__title",
        "contract__subcontractor__name",
    ]

    ordering_fields = [
        "invoice_date",
        "amount",
        "created_at",
    ]

    def get_serializer_class(self):
        if self.action == "retrieve":
            return ContractInvoiceDetailsSerializer

        return ContractInvoiceSerializer

    def get_queryset(self):
        queryset = super().get_queryset()

        contract_id = self.request.query_params.get("contract")

        if contract_id:
            queryset = queryset.filter(
                contract_id=contract_id
            )

        return queryset
class ContractInvoiceDocumentViewSet(viewsets.ModelViewSet):
    queryset = (
        ContractInvoiceDocument.objects
        .select_related(
            "invoice",
            "invoice__contract",
        )
    )

    permission_classes = [RBACPermission]
    rbac_resource = "invoice_documents"

    def get_serializer_class(self):
        if self.action in ["create", "update", "partial_update"]:
            return ContractInvoiceDocumentCreateSerializer

        return ContractInvoiceDocumentSerializer


from django.http import HttpResponse
from django.utils import timezone
from rest_framework.views import APIView

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate,
    Table,
    TableStyle,
    Paragraph,
    Spacer,
)

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

import arabic_reshaper
from bidi.algorithm import get_display

from subcontractor.models import Contract
from project.models import Project
from subcontractor.models import Subcontractor


# ---------------------------------------------------
# FONT REGISTRATION (DARI / PASHTO FIX)
# ---------------------------------------------------
pdfmetrics.registerFont(
    TTFont(
        "NotoArabic",
        "fonts/NotoNaskhArabic-VariableFont_wght.ttf",
    )
)


# ---------------------------------------------------
# RTL HELPER
# ---------------------------------------------------
def rtl(text):
    if not text:
        return ""
    return get_display(arabic_reshaper.reshape(str(text)))


class ContractPDFExportView(APIView):

    def get_queryset(self):
        qs = Contract.objects.select_related(
            "project",
            "subcontractor",
        )

        search = self.request.GET.get("search")
        status = self.request.GET.get("status")
        project = self.request.GET.get("project")
        subcontractor = self.request.GET.get("subcontractor")

        if search:
            qs = qs.filter(
                contract_number__icontains=search
            ) | qs.filter(
                title__icontains=search
            ) | qs.filter(
                scope_of_work__icontains=search
            )

        if status:
            qs = qs.filter(status=status)

        if project:
            qs = qs.filter(project_id=project)

        if subcontractor:
            qs = qs.filter(subcontractor_id=subcontractor)

        return qs.order_by("-created_at")

    def get_currency_symbol(self, currency):
        return {
            "AFN": "؋",
            "USD": "$",
            "EUR": "€",
        }.get(currency, currency)

    def get(self, request):

        response = HttpResponse(content_type="application/pdf")
        response["Content-Disposition"] = 'attachment; filename="contracts_report.pdf"'

        doc = SimpleDocTemplate(
            response,
            pagesize=landscape(A4),
            leftMargin=15,
            rightMargin=15,
            topMargin=15,
            bottomMargin=30,
        )

        styles = getSampleStyleSheet()

        title_style = ParagraphStyle(
            "title",
            parent=styles["Title"],
            fontName="NotoArabic",
            fontSize=14,
        )

        normal = ParagraphStyle(
            "normal",
            parent=styles["BodyText"],
            fontName="NotoArabic",
            fontSize=7,
            leading=10,
            wordWrap="CJK",
            splitLongWords=True,
        )

        header = ParagraphStyle(
            "contractListHeader",
            parent=normal,
            alignment=1,
            textColor=colors.white,
        )

        qs = self.get_queryset()

        elements = []

        company, branding = build_pdf_branding_elements(
            title="Contracts Report",
            subtitle=f"Generated: {timezone.now().strftime('%Y-%m-%d %H:%M')}",
            request=request,
            styles=styles,
        )
        elements.extend(branding)

        # ---------------------------------------------------
        # RESOLVE FILTER VALUES
        # ---------------------------------------------------
        search = request.GET.get("search", "None")
        status = request.GET.get("status", "All")
        project_id = request.GET.get("project")
        subcontractor_id = request.GET.get("subcontractor")

        project_name = "All"
        subcontractor_name = "All"

        if project_id:
            project_name = (
                Project.objects.filter(id=project_id)
                .values_list("name", flat=True)
                .first()
                or "Unknown"
            )

        if subcontractor_id:
            subcontractor_name = (
                Subcontractor.objects.filter(id=subcontractor_id)
                .values_list("name", flat=True)
                .first()
                or "Unknown"
            )

        # ---------------------------------------------------
        # FILTER TABLE (FULL FIX)
        # ---------------------------------------------------
        filter_table = Table(
            [
                [safe_paragraph("Search", normal), safe_paragraph(search, normal, transform=rtl)],
                [safe_paragraph("Status", normal), safe_paragraph(status, normal, transform=rtl)],
                [safe_paragraph("Project", normal), safe_paragraph(project_name, normal, transform=rtl)],
                [safe_paragraph("Subcontractor", normal), safe_paragraph(subcontractor_name, normal, transform=rtl)],
                [safe_paragraph("Ordering", normal), safe_paragraph(request.GET.get("ordering", "-created_at"), normal)],
                [safe_paragraph("Total Results", normal), safe_paragraph(str(qs.count()), normal)],
            ],
            colWidths=fit_col_widths([140, 300], doc.width),
            splitByRow=True,
        )

        filter_table.setStyle(
            TableStyle([
                ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
                ("BACKGROUND", (0, 0), (0, -1), colors.lightgrey),
                ("FONTNAME", (0, 0), (-1, -1), "NotoArabic"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ])
        )

        elements.append(filter_table)
        elements.append(Spacer(1, 12))

        # ---------------------------------------------------
        # TABLE HEADER
        # ---------------------------------------------------
        data = [[
            safe_paragraph("Contract #", header),
            safe_paragraph("Title", header),
            safe_paragraph("Project", header),
            safe_paragraph("Subcontractor", header),
            safe_paragraph("Status", header),
            safe_paragraph("Currency", header),
            safe_paragraph("Value", header),
            safe_paragraph("Paid", header),
            safe_paragraph("Remaining", header),
            safe_paragraph("%", header),
        ]]

        totals = {}

        # ---------------------------------------------------
        # ROWS
        # ---------------------------------------------------
        for c in qs:

            currency = c.currency
            symbol = self.get_currency_symbol(currency)

            value = float(c.contract_value or 0)
            paid = float(c.total_paid or 0)
            remaining = float(c.remaining_amount or 0)

            totals.setdefault(currency, {"v": 0, "p": 0, "r": 0})

            totals[currency]["v"] += value
            totals[currency]["p"] += paid
            totals[currency]["r"] += remaining

            data.append([
                safe_paragraph(c.contract_number, normal),
                safe_paragraph(c.title, normal, transform=rtl),
                safe_paragraph(getattr(c.project, "name", ""), normal, transform=rtl),
                safe_paragraph(getattr(c.subcontractor, "name", ""), normal, transform=rtl),
                safe_paragraph(c.status, normal, transform=rtl),
                safe_paragraph(currency, normal),
                safe_paragraph(f"{symbol}{value:,.2f}", normal),
                safe_paragraph(f"{symbol}{paid:,.2f}", normal),
                safe_paragraph(f"{symbol}{remaining:,.2f}", normal),
                safe_paragraph(f"{c.completion_percentage}%", normal),
            ])

        # ---------------------------------------------------
        # TOTALS SECTION
        # ---------------------------------------------------
        data.append([""] * 10)

        for cur, t in totals.items():
            symbol = self.get_currency_symbol(cur)

            data.append([
                "",
                "",
                "",
                "",
                safe_paragraph(f"TOTAL ({cur})", normal, transform=rtl),
                "",
                safe_paragraph(f"{symbol}{t['v']:,.2f}", normal),
                safe_paragraph(f"{symbol}{t['p']:,.2f}", normal),
                safe_paragraph(f"{symbol}{t['r']:,.2f}", normal),
                "",
            ])

        # ---------------------------------------------------
        # TABLE STYLE
        # ---------------------------------------------------
        table = Table(
            data,
            repeatRows=1,
            colWidths=fit_col_widths([70, 120, 90, 110, 60, 60, 80, 80, 80, 40], doc.width),
            splitByRow=True,
        )

        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#111827")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.black),
            ("FONTSIZE", (0, 0), (-1, -1), 7),
            ("FONTNAME", (0, 0), (-1, -1), "NotoArabic"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("BACKGROUND", (0, -1), (-1, -1), colors.lightgrey),
        ]))

        elements.append(table)

        doc.build(
            elements,
            onFirstPage=lambda canvas, document: draw_pdf_branding_footer(
                canvas,
                document,
                company=company,
                font_name="NotoArabic",
            ),
            onLaterPages=lambda canvas, document: draw_pdf_branding_footer(
                canvas,
                document,
                company=company,
                font_name="NotoArabic",
            ),
        )
        return response
    

from django.http import HttpResponse
from django.utils import timezone
from rest_framework.views import APIView

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate,
    Table,
    TableStyle,
    Paragraph,
    Spacer,
)

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

import arabic_reshaper
from bidi.algorithm import get_display


# ---------------- FONT ----------------
pdfmetrics.registerFont(
    TTFont(
        "NotoArabic",
        "fonts/NotoNaskhArabic-VariableFont_wght.ttf",
    )
)


# ---------------- RTL ----------------
def rtl(text):
    if not text:
        return ""
    return get_display(arabic_reshaper.reshape(str(text)))


class ContractDetailPDFView(APIView):

    def get_object(self, pk):
        return (
            Contract.objects.select_related("project", "subcontractor")
            .with_retention_invoice_total()
            .get(pk=pk)
        )

    def get_currency(self, c):
        return {
            "AFN": "؋",
            "USD": "$",
            "EUR": "€",
        }.get(c, c)

    def get(self, request, pk):

        contract = self.get_object(pk)

        response = HttpResponse(content_type="application/pdf")
        response["Content-Disposition"] = (
            f'attachment; filename="contract_{contract.contract_number}.pdf"'
        )

        doc = SimpleDocTemplate(
            response,
            pagesize=A4,
            leftMargin=20,
            rightMargin=20,
            topMargin=20,
            bottomMargin=32,
        )

        styles = getSampleStyleSheet()

        title_style = ParagraphStyle(
            "title",
            parent=styles["Title"],
            fontName="NotoArabic",
            fontSize=14,
            wordWrap="CJK",
            splitLongWords=True,
        )

        normal = ParagraphStyle(
            "normal",
            parent=styles["BodyText"],
            fontName="NotoArabic",
            fontSize=9,
            leading=12,
            wordWrap="CJK",
            splitLongWords=True,
        )

        table_header = ParagraphStyle(
            "contractDetailHeader",
            parent=normal,
            fontSize=7,
            leading=9,
            alignment=1,
            textColor=colors.white,
        )

        table_cell = ParagraphStyle(
            "contractDetailCell",
            parent=normal,
            fontSize=7,
            leading=9,
        )

        elements = []

        currency_symbol = self.get_currency(contract.currency)
        summary = ContractService.get_financial_summary(contract)

        def money(value):
            if value is None:
                return "-"
            return f"{currency_symbol}{value:,.2f}"

        company, branding = build_pdf_branding_elements(
            title="Contract Detail Report",
            subtitle=f"Generated: {timezone.now().strftime('%Y-%m-%d %H:%M')}",
            request=request,
            styles=styles,
        )
        elements.extend(branding)

        # ---------------------------------------------------
        # BASIC INFO
        # ---------------------------------------------------
        info_table = Table([
            [safe_paragraph("Contract No", table_cell, transform=rtl), safe_paragraph(contract.contract_number, table_cell)],
            [safe_paragraph("Title", table_cell, transform=rtl), safe_paragraph(contract.title, table_cell, transform=rtl)],
            [safe_paragraph("Status", table_cell, transform=rtl), safe_paragraph(contract.status, table_cell, transform=rtl)],
            [safe_paragraph("Project", table_cell, transform=rtl), safe_paragraph(contract.project.name, table_cell, transform=rtl)],
            [safe_paragraph("Subcontractor", table_cell, transform=rtl), safe_paragraph(contract.subcontractor.name, table_cell, transform=rtl)],
            [safe_paragraph("Start Date", table_cell, transform=rtl), safe_paragraph(str(contract.start_date), table_cell)],
            [safe_paragraph("End Date", table_cell, transform=rtl), safe_paragraph(str(contract.end_date), table_cell)],
            [safe_paragraph("Adjusted End", table_cell, transform=rtl), safe_paragraph(str(contract.adjusted_end_date), table_cell)],
        ], colWidths=fit_col_widths([140, 340], doc.width), splitByRow=True)

        info_table.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
            ("BACKGROUND", (0, 0), (0, -1), colors.lightgrey),
            ("FONTNAME", (0, 0), (-1, -1), "NotoArabic"),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
        ]))

        elements.append(info_table)
        elements.append(Spacer(1, 12))

        # ---------------------------------------------------
        # FINANCIAL SUMMARY
        # ---------------------------------------------------
        financial_table = Table([
            [safe_paragraph("Contract Value", table_cell, transform=rtl), safe_paragraph(money(contract.contract_value), table_cell)],
            [safe_paragraph("Variation", table_cell, transform=rtl), safe_paragraph(money(contract.total_variation_amount), table_cell)],
            [safe_paragraph("Adjusted Value", table_cell, transform=rtl), safe_paragraph(money(contract.adjusted_contract_value), table_cell)],
            [safe_paragraph("Total Invoiced", table_cell, transform=rtl), safe_paragraph(money(contract.total_invoiced), table_cell)],
            [safe_paragraph("Paid to Subcontractor", table_cell, transform=rtl), safe_paragraph(money(contract.total_paid), table_cell)],
            [
                safe_paragraph("Contract Expenses", table_cell, transform=rtl),
                safe_paragraph(
                    f"USD {summary['total_contract_expenses_usd']:,.2f} / "
                    f"AFN {summary['total_contract_expenses_afn']:,.2f}",
                    table_cell,
                ),
            ],
            [
                safe_paragraph("Total Cash Outflow", table_cell, transform=rtl),
                safe_paragraph(
                    f"USD {summary['total_cash_outflow_usd']:,.2f} / "
                    f"AFN {summary['total_cash_outflow_afn']:,.2f}",
                    table_cell,
                ),
            ],
            [safe_paragraph("Remaining", table_cell, transform=rtl), safe_paragraph(money(contract.remaining_amount), table_cell)],
            [safe_paragraph("Retention", table_cell, transform=rtl), safe_paragraph(money(contract.retention_amount), table_cell)],
            [safe_paragraph("Retention Balance", table_cell, transform=rtl), safe_paragraph(money(contract.retention_balance), table_cell)],
        ], colWidths=fit_col_widths([200, 280], doc.width), splitByRow=True)

        financial_table.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
            ("BACKGROUND", (0, 0), (0, -1), colors.lightgrey),
            ("FONTNAME", (0, 0), (-1, -1), "NotoArabic"),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
        ]))

        elements.append(financial_table)
        elements.append(Spacer(1, 12))

        # ---------------------------------------------------
        # SCOPE OF WORK
        # ---------------------------------------------------
        elements.append(Paragraph(rtl("Scope of Work"), title_style))
        elements.append(Paragraph(rtl(contract.scope_of_work), normal))
        elements.append(Spacer(1, 10))

        # ---------------------------------------------------
        # NOTES
        # ---------------------------------------------------
        if contract.notes:
            elements.append(Paragraph(rtl("Notes"), title_style))
            elements.append(Paragraph(rtl(contract.notes), normal))
            elements.append(Spacer(1, 10))

        # ---------------------------------------------------
        # PAYMENTS (simple)
        # ---------------------------------------------------
        payments_data = [[
            safe_paragraph("Date", table_header, transform=rtl),
            safe_paragraph("Type", table_header, transform=rtl),
            safe_paragraph("Amount", table_header, transform=rtl),
            safe_paragraph("Reference", table_header, transform=rtl),
        ]]

        for p in contract.payments.all().order_by("-payment_date"):
            payments_data.append([
                safe_paragraph(str(p.payment_date), table_cell),
                safe_paragraph(p.payment_type, table_cell, transform=rtl),
                safe_paragraph(f"{currency_symbol}{p.amount:,.2f}", table_cell),
                safe_paragraph(p.reference_number, table_cell),
            ])

        payments_table = Table(
            payments_data,
            repeatRows=1,
            colWidths=fit_col_widths([80, 110, 110, 240], doc.width),
            splitByRow=True,
        )

        payments_table.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#111827")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, -1), "NotoArabic"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
        ]))

        elements.append(Paragraph(rtl("Payments"), title_style))
        elements.append(payments_table)
        elements.append(Spacer(1, 12))

        # ---------------------------------------------------
        # COMBINED FINANCIAL TIMELINE (display only)
        # ---------------------------------------------------
        timeline = ContractService.get_financial_timeline(contract)["results"]
        timeline_data = [[
            safe_paragraph("Date", table_header, transform=rtl),
            safe_paragraph("Type", table_header, transform=rtl),
            safe_paragraph("Reference", table_header, transform=rtl),
            safe_paragraph("Description", table_header, transform=rtl),
            safe_paragraph("Amount", table_header, transform=rtl),
        ]]

        for item in timeline:
            sign = "+" if item["direction"] == "in" else "-"
            label = "Payment" if item["transaction_type"] == "payment" else "Expense"
            timeline_data.append([
                safe_paragraph(str(item["date"]), table_cell),
                safe_paragraph(label, table_cell, transform=rtl),
                safe_paragraph(item["reference"], table_cell, transform=rtl),
                safe_paragraph(item["description"] or item["title"], table_cell, transform=rtl),
                safe_paragraph(f"{sign}{item['currency']} {item['amount']:,.2f}", table_cell),
            ])

        timeline_table = Table(
            timeline_data,
            repeatRows=1,
            colWidths=fit_col_widths([70, 70, 90, 240, 85], doc.width),
            splitByRow=True,
        )

        timeline_table.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#111827")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, -1), "NotoArabic"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]))

        elements.append(Paragraph(rtl("Financial Timeline"), title_style))
        elements.append(timeline_table)

        # ---------------------------------------------------
        # BUILD PDF
        # ---------------------------------------------------
        doc.build(
            elements,
            onFirstPage=lambda canvas, document: draw_pdf_branding_footer(
                canvas,
                document,
                company=company,
                font_name="NotoArabic",
            ),
            onLaterPages=lambda canvas, document: draw_pdf_branding_footer(
                canvas,
                document,
                company=company,
                font_name="NotoArabic",
            ),
        )
        return response
