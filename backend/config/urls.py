from django.contrib import admin
from django.urls import path

from core.views import (
    ChatView,
    ConversationDetailView,
    ConversationDraftListView,
    ConversationListView,
    ConversationSummaryView,
    CorpusDetailView,
    CorpusListView,
    DemoLoginView,
    DocumentDraftDetailView,
    HealthView,
    LoginView,
    MessageFeedbackView,
    PreferencesView,
    PrivateDocumentDetailView,
    PrivateDocumentListView,
    PrivateDocumentReviewView,
    PullModelView,
    RegisterView,
    TrainView,
)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', HealthView.as_view(), name='health'),
    path('api/register/', RegisterView.as_view(), name='register'),
    path('api/login/', LoginView.as_view(), name='login'),
    path('api/demo-login/', DemoLoginView.as_view(), name='demo-login'),
    path('api/chat/', ChatView.as_view(), name='chat'),
    path('api/conversations/', ConversationListView.as_view(), name='conversation-list'),
    path(
        'api/conversations/<uuid:conversation_id>/',
        ConversationDetailView.as_view(),
        name='conversation-detail',
    ),
    path(
        'api/conversations/<uuid:conversation_id>/summary/',
        ConversationSummaryView.as_view(),
        name='conversation-summary',
    ),
    path(
        'api/conversations/<uuid:conversation_id>/drafts/',
        ConversationDraftListView.as_view(),
        name='conversation-drafts',
    ),
    path(
        'api/drafts/<uuid:draft_id>/',
        DocumentDraftDetailView.as_view(),
        name='draft-detail',
    ),
    path(
        'api/messages/<uuid:message_id>/feedback/',
        MessageFeedbackView.as_view(),
        name='message-feedback',
    ),
    path('api/preferences/', PreferencesView.as_view(), name='preferences'),
    path('api/corpus/', CorpusListView.as_view(), name='corpus-list'),
    path(
        'api/corpus/<uuid:document_id>/',
        CorpusDetailView.as_view(),
        name='corpus-detail',
    ),
    path('api/train/', TrainView.as_view(), name='train'),
    path('api/documents/', PrivateDocumentListView.as_view(), name='document-list'),
    path(
        'api/documents/<uuid:document_id>/',
        PrivateDocumentDetailView.as_view(),
        name='document-detail',
    ),
    path(
        'api/documents/<uuid:document_id>/review/',
        PrivateDocumentReviewView.as_view(),
        name='document-review',
    ),
    path('api/models/pull/', PullModelView.as_view(), name='pull-model'),
]
